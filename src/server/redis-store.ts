/**
 * Tables in Redis, for hosts that run several server instances (Vercel).
 *
 * Each table is a hash with its version (`v`) and its document (`d`). A
 * write is one Lua script that checks the version, stores the document,
 * renews its expiry and publishes the change, so it either happens in full
 * or not at all.
 */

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

export type RedisLogger = (message: string, error?: unknown) => void;

export class RedisStore implements RoomStore {
  readonly kind = 'redis' as const;
  private readonly redis: Redis;
  private subscriber: Redis | null = null;
  private readonly listeners = new Map<string, Set<RoomListener>>();

  constructor(
    private readonly url: string,
    private readonly log: RedisLogger = () => {},
  ) {
    this.redis = this.connect();
  }

  private connect(): Redis {
    const client = new Redis(this.url, {
      connectTimeout: 5_000,
      maxRetriesPerRequest: 2,
      enableAutoPipelining: false,
    });
    client.on('error', (error) => this.log('redis error', error));
    return client;
  }

  /** The connection that listens for changes; opened on first use. */
  private listen(): Redis {
    if (this.subscriber) return this.subscriber;
    const subscriber = this.connect();
    subscriber.on('message', (channel: string, payload: string) => {
      const targets = this.listeners.get(channel);
      if (!targets || targets.size === 0) return;
      let message: RoomMessage;
      try {
        message = JSON.parse(payload) as RoomMessage;
      } catch (error) {
        this.log('bad message', error);
        return;
      }
      for (const listener of [...targets]) listener(message);
    });
    this.subscriber = subscriber;
    return subscriber;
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
    const result = await this.redis.eval(
      REPLACE,
      1,
      key(room.code),
      String(expectedVersion),
      String(room.version),
      JSON.stringify(room),
      String(ROOM_TTL_MS),
      JSON.stringify(events),
    );
    return result === 1;
  }

  async remove(code: string): Promise<void> {
    await this.redis.del(key(code));
  }

  async publish(code: string, message: RoomMessage): Promise<void> {
    await this.redis.publish(key(code), JSON.stringify(message));
  }

  async subscribe(code: string, listener: RoomListener): Promise<() => void> {
    const channel = key(code);
    let targets = this.listeners.get(channel);
    if (!targets) {
      targets = new Set();
      this.listeners.set(channel, targets);
      await this.listen().subscribe(channel);
    }
    targets.add(listener);
    return () => {
      const current = this.listeners.get(channel);
      if (!current) return;
      current.delete(listener);
      if (current.size > 0) return;
      this.listeners.delete(channel);
      this.subscriber?.unsubscribe(channel).catch((error) => this.log('unsubscribe failed', error));
    };
  }

  async ping(): Promise<number> {
    const started = performance.now();
    await this.redis.ping();
    return performance.now() - started;
  }

  async close(): Promise<void> {
    this.listeners.clear();
    this.subscriber?.disconnect();
    this.redis.disconnect();
  }
}
