/**
 * Tables in Redis, for hosts that run several server instances (Vercel).
 *
 * Each table is a hash with its version (`v`) and its document (`d`). A
 * write is one Lua script that checks the version, stores the document,
 * renews its expiry and publishes the change, so it either happens in full
 * or not at all.
 *
 * Changes reach this process over a second connection that subscribes to
 * one channel per table. Redis does not keep messages for a subscriber
 * that is not listening, so whenever that connection has been away the
 * tables it carries are read again and handed to the listeners.
 */

import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import type { GameEvent } from '../engine';
import {
  ROOM_TTL_MS,
  type RoomDoc,
  type RoomListener,
  type RoomMessage,
  type RoomStore,
} from './store';

const key = (code: string): string => `amk:room:${code}`;

const CREATE = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
redis.call('HSET', KEYS[1], 'v', ARGV[1], 'd', ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return 1`;

const REPLACE = `
local v = redis.call('HGET', KEYS[1], 'v')
if not v then return -1 end
if v ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'v', ARGV[2], 'd', ARGV[3])
redis.call('PEXPIRE', KEYS[1], ARGV[4])
redis.call('PUBLISH', KEYS[1], '{"kind":"update","events":' .. ARGV[5] .. ',"room":' .. ARGV[3] .. '}')
return 1`;

const REMOVE = `
local v = redis.call('HGET', KEYS[1], 'v')
if not v or v ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
redis.call('PUBLISH', KEYS[1], '{"kind":"gone"}')
return 1`;

export type RedisLogger = (message: string, error?: unknown) => void;

export interface RedisStoreOptions {
  /**
   * A change this process makes to a table it is listening to must come
   * back over the listening connection within this time; if it does not,
   * that connection is taken to be dead and is replaced.
   */
  echoTimeoutMs?: number;
}

interface Channel {
  listeners: Set<RoomListener>;
  /** Settles when Redis has confirmed the subscription, or refused it. */
  ready: Promise<void>;
  confirmed: boolean;
  /** The oldest change made here that has not come back yet. */
  awaiting: { version: number; since: number } | null;
}

export class RedisStore implements RoomStore {
  readonly kind = 'redis' as const;
  private readonly redis: Redis;
  private readonly echoTimeoutMs: number;
  private subscriber: Redis | null = null;
  private readonly channels = new Map<string, Channel>();
  private echoTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(
    private readonly url: string,
    private readonly log: RedisLogger = () => {},
    options: RedisStoreOptions = {},
  ) {
    this.echoTimeoutMs = options.echoTimeoutMs ?? 5_000;
    this.redis = this.connect();
  }

  private connect(): Redis {
    const client = new Redis(this.url, {
      connectTimeout: 5_000,
      maxRetriesPerRequest: 2,
      enableAutoPipelining: false,
      // Keeps an idle connection from being dropped on the way, and notices one that was.
      keepAlive: 30_000,
    });
    client.on('error', (error) => this.log('redis error', error));
    return client;
  }

  /** The connection that listens for changes; opened on first use. */
  private listen(): Redis {
    if (this.subscriber) return this.subscriber;
    const subscriber = this.connect();
    subscriber.on('message', (channel: string, payload: string) => {
      const entry = this.channels.get(channel);
      if (!entry) return;
      let message: RoomMessage;
      try {
        message = JSON.parse(payload) as RoomMessage;
      } catch (error) {
        this.log('bad message', error);
        return;
      }
      this.deliver(entry, message);
    });
    let connectedBefore = false;
    subscriber.on('ready', () => {
      if (connectedBefore) void this.resync();
      connectedBefore = true;
    });
    this.subscriber = subscriber;
    return subscriber;
  }

  private deliver(entry: Channel, message: RoomMessage): void {
    if (
      entry.awaiting &&
      (message.kind === 'gone' ||
        (message.kind === 'update' && message.room.version >= entry.awaiting.version))
    ) {
      entry.awaiting = null;
    }
    for (const listener of [...entry.listeners]) {
      try {
        listener(message);
      } catch (error) {
        this.log('listener failed', error);
      }
    }
  }

  /**
   * After the listening connection has been away: subscribes again, then
   * reads every table it carries and hands the current state to the
   * listeners, so that nothing published in the meantime stays unseen.
   */
  private async resync(): Promise<void> {
    const channels = [...this.channels.keys()];
    if (channels.length === 0 || this.closed) return;
    try {
      // Once this is confirmed every later change arrives as a message, so
      // reading afterwards cannot miss one.
      await this.listen().subscribe(...channels);
    } catch (error) {
      this.log('subscribing again failed', error);
      return;
    }
    for (const channel of channels) {
      const entry = this.channels.get(channel);
      if (!entry || !channel.startsWith('amk:room:')) continue;
      try {
        const doc = await this.redis.hget(channel, 'd');
        if (this.channels.get(channel) !== entry) continue;
        this.deliver(
          entry,
          doc ? { kind: 'update', room: JSON.parse(doc) as RoomDoc, events: [] } : { kind: 'gone' },
        );
      } catch (error) {
        this.log('reading a table again failed', error);
      }
    }
  }

  /** Notes that a change made here should come back over the listening connection. */
  private expectEcho(channel: string, version: number): void {
    const entry = this.channels.get(channel);
    if (!entry || !entry.confirmed || entry.awaiting) return;
    entry.awaiting = { version, since: Date.now() };
    if (this.echoTimer) return;
    this.echoTimer = setTimeout(() => this.checkEchoes(), this.echoTimeoutMs + 50);
    this.echoTimer.unref?.();
  }

  private checkEchoes(): void {
    this.echoTimer = null;
    if (this.closed) return;
    const now = Date.now();
    let overdue = false;
    let oldest = Infinity;
    for (const entry of this.channels.values()) {
      if (!entry.awaiting) continue;
      if (now - entry.awaiting.since >= this.echoTimeoutMs) overdue = true;
      else oldest = Math.min(oldest, entry.awaiting.since);
    }
    if (overdue) {
      for (const entry of this.channels.values()) entry.awaiting = null;
      this.log('changes are not coming back from Redis; replacing the listening connection');
      // Reconnecting ends in "ready", which subscribes and reads everything again.
      if (this.subscriber?.status === 'ready') this.subscriber.disconnect(true);
      return;
    }
    if (oldest !== Infinity) {
      this.echoTimer = setTimeout(
        () => this.checkEchoes(),
        Math.max(50, oldest + this.echoTimeoutMs - now + 50),
      );
      this.echoTimer.unref?.();
    }
  }

  async get(code: string): Promise<RoomDoc | null> {
    const doc = await this.redis.hget(key(code), 'd');
    return doc ? (JSON.parse(doc) as RoomDoc) : null;
  }

  async create(room: RoomDoc): Promise<boolean> {
    const result = await this.redis.eval(
      CREATE,
      1,
      key(room.code),
      String(room.version),
      JSON.stringify(room),
      String(ROOM_TTL_MS),
    );
    return result === 1;
  }

  async replace(room: RoomDoc, expectedVersion: number, events: GameEvent[]): Promise<boolean> {
    const channel = key(room.code);
    const result = await this.redis.eval(
      REPLACE,
      1,
      channel,
      String(expectedVersion),
      String(room.version),
      JSON.stringify(room),
      String(ROOM_TTL_MS),
      JSON.stringify(events),
    );
    if (result !== 1) return false;
    this.expectEcho(channel, room.version);
    return true;
  }

  async remove(code: string, expectedVersion: number): Promise<boolean> {
    const result = await this.redis.eval(REMOVE, 1, key(code), String(expectedVersion));
    return result === 1;
  }

  async publish(code: string, message: RoomMessage): Promise<void> {
    await this.redis.publish(key(code), JSON.stringify(message));
  }

  subscribe(code: string, listener: RoomListener): Promise<() => void> {
    return this.listenOn(key(code), listener);
  }

  private async listenOn(channel: string, listener: RoomListener): Promise<() => void> {
    let entry = this.channels.get(channel);
    if (!entry) {
      const created: Channel = {
        listeners: new Set(),
        ready: Promise.resolve(),
        confirmed: false,
        awaiting: null,
      };
      created.ready = this.listen()
        .subscribe(channel)
        .then(() => {
          created.confirmed = true;
        });
      this.channels.set(channel, created);
      entry = created;
    }
    const mine = entry;
    mine.listeners.add(listener);
    try {
      await mine.ready;
    } catch (error) {
      // Forget the channel, so that the next attempt subscribes afresh.
      mine.listeners.delete(listener);
      if (this.channels.get(channel) === mine) this.channels.delete(channel);
      throw error;
    }
    return () => {
      if (!mine.listeners.delete(listener) || mine.listeners.size > 0) return;
      if (this.channels.get(channel) !== mine) return;
      this.channels.delete(channel);
      this.subscriber?.unsubscribe(channel).catch((error) => this.log('unsubscribe failed', error));
    };
  }

  async ping(): Promise<number> {
    const started = performance.now();
    await this.redis.ping();
    return performance.now() - started;
  }

  async echo(timeoutMs = 3_000): Promise<number> {
    const channel = `amk:echo:${randomUUID()}`;
    let heard: () => void = () => {};
    const arrived = new Promise<void>((resolve) => {
      heard = resolve;
    });
    const stop = await this.listenOn(channel, () => heard());
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = performance.now();
    try {
      await this.redis.publish(channel, '{"kind":"gone"}');
      await Promise.race([
        arrived,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('The message did not come back')), timeoutMs);
        }),
      ]);
      return performance.now() - started;
    } finally {
      clearTimeout(timer);
      stop();
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.echoTimer) clearTimeout(this.echoTimer);
    this.echoTimer = null;
    this.channels.clear();
    this.subscriber?.disconnect();
    this.redis.disconnect();
  }
}
