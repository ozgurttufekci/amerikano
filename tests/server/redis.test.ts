/**
 * The Redis store against a real Redis. Apart from the first group, these
 * are skipped unless REDIS_URL is set; `npm run test:redis` starts a Redis
 * in Docker and runs this file.
 */

import { createServer, connect as connectTo, type Server, type Socket } from 'node:net';
import Redis from 'ioredis';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { RoomHub } from '../../src/server/hub';
import { RedisStore } from '../../src/server/redis-store';
import { RoomService, hashToken } from '../../src/server/rooms';
import { ROOM_TTL_MS, type RoomDoc, type RoomMessage } from '../../src/server/store';

const url = process.env.REDIS_URL ?? '';
const stores: RedisStore[] = [];
const admin = url ? new Redis(url) : null;

function store(
  target = url,
  options: ConstructorParameters<typeof RedisStore>[2] = {},
): RedisStore {
  const created = new RedisStore(target, () => {}, options);
  stores.push(created);
  return created;
}

const versions = (messages: RoomMessage[]): number[] =>
  messages.flatMap((message) => (message.kind === 'update' ? [message.room.version] : []));

function room(code: string, version = 1): RoomDoc {
  return {
    code,
    version,
    createdAt: 1,
    updatedAt: 1,
    phase: 'lobby',
    host: 0,
    settings: { startingRound: 1, turnSeconds: 90 },
    seats: [],
    game: null,
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A port on this machine that nothing is listening on. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address() as { port: number };
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Forwards connections on `port` to the Redis under test, until closed. */
async function relay(port: number): Promise<() => Promise<void>> {
  const target = new URL(url);
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    const upstream = connectTo(Number(target.port || 6379), target.hostname);
    for (const end of [socket, upstream]) {
      sockets.add(end);
      end.on('error', () => {});
      end.on('close', () => sockets.delete(end));
    }
    socket.pipe(upstream).pipe(socket);
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  return async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  };
}

async function until(check: () => boolean | Promise<boolean>, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('Timed out');
    await wait(10);
  }
}

afterEach(async () => {
  await Promise.all(stores.splice(0).map((s) => s.close()));
  await admin?.flushdb();
});

afterAll(() => {
  admin?.disconnect();
});

describe('redis store without a server', () => {
  it('fails to subscribe every time, rather than pretending after the first failure', async () => {
    // Nothing listens on this port.
    const s = store('redis://127.0.0.1:1');
    await expect(s.subscribe('BCDF', () => {})).rejects.toThrow();
    // The failed attempt must not leave the table looking subscribed.
    await expect(s.subscribe('BCDF', () => {})).rejects.toThrow();
  });
});

describe.skipIf(!url)('redis store', () => {
  it('creates a table once and reads it back', async () => {
    const s = store();
    expect(await s.get('BCDF')).toBeNull();
    expect(await s.create(room('BCDF'))).toBe(true);
    expect(await s.create(room('BCDF'))).toBe(false);
    expect(await s.get('BCDF')).toEqual(room('BCDF'));
    expect(await s.ping()).toBeGreaterThanOrEqual(0);
  });

  it('expires tables a day after their last change', async () => {
    const s = store();
    await s.create(room('BCDF'));
    const ttl = await admin!.pttl('amk:room:BCDF');
    expect(ttl).toBeGreaterThan(ROOM_TTL_MS - 5_000);
    expect(ttl).toBeLessThanOrEqual(ROOM_TTL_MS);
  });

  it('replaces a table only when the version still matches', async () => {
    const s = store();
    await s.create(room('BCDF'));
    expect(await s.replace(room('BCDF', 2), 1, [])).toBe(true);
    // A second writer that also read version 1 loses.
    expect(await s.replace({ ...room('BCDF', 2), host: 5 }, 1, [])).toBe(false);
    expect((await s.get('BCDF'))!.host).toBe(0);
    expect(await s.replace(room('BCDF', 3), 2, [])).toBe(true);
    expect(await s.replace(room('ZZZZ', 2), 1, [])).toBe(false);
  });

  it('lets exactly one of many simultaneous writers win', async () => {
    const writers = [store(), store(), store()];
    await writers[0].create(room('BCDF'));
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        writers[i % 3].replace({ ...room('BCDF', 2), host: i }, 1, []),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await writers[0].get('BCDF'))!.host).toBe(results.indexOf(true));
  });

  it('delivers every change to listeners on other connections', async () => {
    const writer = store();
    const listener = store();
    const seen: RoomMessage[] = [];
    const stop = await listener.subscribe('BCDF', (message) => seen.push(message));
    await writer.create(room('BCDF'));
    await writer.replace(room('BCDF', 2), 1, [{ t: 'reshuffle' }]);
    await writer.publish('BCDF', { kind: 'fx', reaction: { seat: 1, emoji: '🎉', at: 5 } });
    await until(() => seen.length === 2);
    expect(seen).toEqual([
      { kind: 'update', room: room('BCDF', 2), events: [{ t: 'reshuffle' }] },
      { kind: 'fx', reaction: { seat: 1, emoji: '🎉', at: 5 } },
    ]);

    stop();
    await wait(50);
    await writer.replace(room('BCDF', 3), 2, []);
    await wait(100);
    expect(seen).toHaveLength(2);
  });

  it('keeps unicode names and large documents intact', async () => {
    const s = store();
    const doc = room('BCDF');
    doc.seats.push({
      name: 'Özgür "ç" 🎴 \\ \n',
      bot: false,
      tokenHash: 'x'.repeat(64),
      conns: [{ id: 'c1', at: 5 }],
      goneAt: null,
      away: false,
      left: false,
    });
    await s.create(doc);
    const seen: RoomMessage[] = [];
    await s.subscribe('BCDF', (message) => seen.push(message));
    const next = { ...doc, version: 2 };
    await s.replace(next, 1, []);
    await until(() => seen.length === 1);
    expect(await s.get('BCDF')).toEqual(next);
    expect(seen[0]).toEqual({ kind: 'update', room: next, events: [] });
  });

  it('removes a table only at the version it was asked to remove, and says so', async () => {
    const s = store();
    const seen: RoomMessage[] = [];
    await s.subscribe('BCDF', (message) => seen.push(message));
    await s.create(room('BCDF'));
    await s.replace(room('BCDF', 2), 1, []);
    // Someone changed the table after this writer read it.
    expect(await s.remove('BCDF', 1)).toBe(false);
    expect(await s.get('BCDF')).not.toBeNull();
    expect(await s.remove('BCDF', 2)).toBe(true);
    expect(await s.get('BCDF')).toBeNull();
    expect(await s.remove('BCDF', 2)).toBe(false);
    await until(() => seen.length === 2);
    expect(seen.map((message) => message.kind)).toEqual(['update', 'gone']);
  });

  it('sends a message through a channel and gets it back', async () => {
    const s = store();
    const ms = await s.echo();
    expect(ms).toBeGreaterThanOrEqual(0);
    expect(ms).toBeLessThan(2_000);
    // The check leaves no subscription behind.
    await until(async () => (await admin!.pubsub('CHANNELS', 'amk:echo:*')).length === 0);
  });

  it('subscribes once for several listeners and stops when the last one leaves', async () => {
    const s = store();
    const writer = store();
    await writer.create(room('BCDF'));
    const a: RoomMessage[] = [];
    const b: RoomMessage[] = [];
    const [stopA, stopB] = await Promise.all([
      s.subscribe('BCDF', (message) => a.push(message)),
      s.subscribe('BCDF', (message) => b.push(message)),
    ]);
    await writer.replace(room('BCDF', 2), 1, []);
    await until(() => a.length === 1 && b.length === 1);

    stopA();
    stopA();
    await writer.replace(room('BCDF', 3), 2, []);
    await until(() => b.length === 2);
    expect(versions(a)).toEqual([2]);

    stopB();
    await until(async () => (await admin!.pubsub('NUMSUB', 'amk:room:BCDF'))[1] === 0);
    // Listening again after everyone left subscribes afresh.
    const c: RoomMessage[] = [];
    await s.subscribe('BCDF', (message) => c.push(message));
    await writer.replace(room('BCDF', 4), 3, []);
    await until(() => c.length === 1);
    expect(versions(b)).toEqual([2, 3]);
  });

  it('subscribes afresh after an attempt that failed', async () => {
    // Redis cannot be reached at first, then it can.
    const port = await freePort();
    const s = store(`redis://127.0.0.1:${port}`);
    await expect(s.subscribe('BCDF', () => {})).rejects.toThrow();

    const close = await relay(port);
    try {
      const seen: RoomMessage[] = [];
      await s.subscribe('BCDF', (message) => seen.push(message));
      const writer = store();
      await writer.create(room('BCDF'));
      await writer.replace(room('BCDF', 2), 1, []);
      // The second attempt really subscribed: changes arrive.
      await until(() => versions(seen).includes(2));
    } finally {
      await s.close();
      await close();
    }
  });

  it('catches up on what it missed while its listening connection was away', async () => {
    const s = store();
    const writer = store();
    await writer.create(room('BCDF'));
    const seen: RoomMessage[] = [];
    await s.subscribe('BCDF', (message) => seen.push(message));

    // The listening connection drops, and a change is made before it is back.
    await admin!.call('CLIENT', 'KILL', 'TYPE', 'pubsub');
    await writer.replace(room('BCDF', 2), 1, [{ t: 'reshuffle' }]);
    await until(() => versions(seen).includes(2));

    // It is listening again: later changes arrive as usual.
    await writer.replace(room('BCDF', 3), 2, []);
    await until(() => versions(seen).includes(3));
  });

  it('says that a table is gone if it was removed while the connection was away', async () => {
    const s = store();
    const writer = store();
    await writer.create(room('BCDF'));
    const seen: RoomMessage[] = [];
    await s.subscribe('BCDF', (message) => seen.push(message));
    await admin!.call('CLIENT', 'KILL', 'TYPE', 'pubsub');
    await writer.remove('BCDF', 1);
    await until(() => seen.some((message) => message.kind === 'gone'));
  });

  it('replaces a listening connection that has gone deaf', async () => {
    const s = store(url, { echoTimeoutMs: 150 });
    const writer = store();
    await s.create(room('BCDF'));
    const seen: RoomMessage[] = [];
    await s.subscribe('BCDF', (message) => seen.push(message));
    await s.replace(room('BCDF', 2), 1, []);
    await until(() => versions(seen).includes(2));

    // The connection stays open but stops hearing this table.
    const listening = (s as unknown as { subscriber: Redis }).subscriber;
    await listening.unsubscribe('amk:room:BCDF');
    await s.replace(room('BCDF', 3), 2, []);
    await wait(60);
    expect(versions(seen)).not.toContain(3);

    // The change it made itself never came back, so it starts over and catches up.
    await until(() => versions(seen).includes(3));
    await writer.replace(room('BCDF', 4), 3, []);
    await until(() => versions(seen).includes(4));
  });
});

describe.skipIf(!url)('two server instances sharing redis', () => {
  const GAME = { botMs: 20, stealMs: 40, breakMs: 40 };

  function instance() {
    const service = new RoomService(store(), { gameConfig: GAME, seed: [11], awayAfterMs: 60_000 });
    return { service, hub: new RoomHub(service) };
  }

  it('sees tables created by the other instance and never loses a racing write', async () => {
    const a = instance();
    const b = instance();
    const host = await a.service.create('Ada');
    const guests = await Promise.all(
      ['Leo', 'Mia', 'Can', 'Ece'].map((name, i) =>
        (i % 2 === 0 ? a : b).service.join(host.code, name),
      ),
    );
    const doc = (await b.service.store.get(host.code))!;
    expect(doc.seats.map((s) => s.name).sort()).toEqual(['Ada', 'Can', 'Ece', 'Leo', 'Mia']);
    expect(doc.version).toBe(5);
    expect(new Set(guests.map((g) => g.token)).size).toBe(4);
  });

  it('carries a move made on one instance to a stream held by the other', async () => {
    const a = instance();
    const b = instance();
    const host = await a.service.create('Ada');
    const guest = await b.service.join(host.code, 'Leo');
    const seenByB: RoomMessage[] = [];
    await b.hub.join(host.code, (message) => seenByB.push(message));

    await a.service.command(host.code, host.token, { op: 'start' });
    await a.service.command(host.code, host.token, { op: 'play', action: { type: 'draw' } });
    await until(() => seenByB.filter((m) => m.kind === 'update').length >= 2);
    const last = seenByB.at(-1)!;
    expect(last.kind === 'update' && last.events.map((e) => e.t)).toEqual(['draw']);
    if (last.kind !== 'update') throw new Error('expected an update');
    const view = b.service.snapshot(
      last.room,
      b.service.seatOf(last.room, hashToken(guest.token)),
      last.events,
    );
    expect(view.you).toBe(1);
    expect(view.events[0]).toMatchObject({ t: 'draw', card: null });
  });

  it('plays a bot turn once, even though both instances wake for it', async () => {
    const a = instance();
    const b = instance();
    const host = await a.service.create('Ada');
    await a.service.command(host.code, host.token, { op: 'addBot' });
    const updates: RoomMessage[] = [];
    await a.hub.join(host.code, (message) => updates.push(message));
    await b.hub.join(host.code, () => {});

    await a.service.command(host.code, host.token, { op: 'start' });
    const taken = (await a.service.command(host.code, host.token, {
      op: 'play',
      action: { type: 'take' },
    }))!;
    const after = (await a.service.command(host.code, host.token, {
      op: 'play',
      action: { type: 'discard', card: taken.game!.hand[0] },
    }))!;
    // Let both hubs learn the state, then wait for the bot to finish its turn.
    a.hub.observe((await a.service.store.get(host.code))!);
    b.hub.observe((await b.service.store.get(host.code))!);
    await until(async () => (await a.service.store.get(host.code))!.game!.round.turn === 0, 5_000);

    const final = (await a.service.store.get(host.code))!;
    const versions = updates.flatMap((m) => (m.kind === 'update' ? [m.room.version] : []));
    // Every version appears exactly once, in order: no step was applied twice.
    const mine = versions.filter((v) => v > after.version);
    expect(mine).toEqual(Array.from({ length: mine.length }, (_, i) => after.version + 1 + i));
    expect(final.version).toBe(mine.at(-1));
    expect(final.game!.botFaults).toBe(0);
    // No card was duplicated or lost along the way.
    const r = final.game!.round;
    const cards = [...r.stock, ...r.discard, ...r.hands.flat(), ...r.melds.flatMap((m) => m.cards)];
    expect(cards).toHaveLength(108);
    expect(new Set(cards).size).toBe(108);
  });

  it('costs one read and one write per move', async () => {
    const service = new RoomService(store(), {
      gameConfig: GAME,
      seed: [5],
      awayAfterMs: 3_600_000,
    });
    const host = await service.create('Ada');
    const guest = await service.join(host.code, 'Leo');
    await service.command(host.code, host.token, { op: 'start' });

    const count = async (fn: () => Promise<unknown>) => {
      await admin!.config('RESETSTAT');
      await fn();
      const stats = await admin!.info('commandstats');
      const calls = (name: string) =>
        Number(new RegExp(`cmdstat_${name}:calls=(\\d+)`).exec(stats)?.[1] ?? 0);
      // Commands run inside the write script are counted by Redis too; take them out.
      const scripts = calls('eval') + calls('evalsha');
      return {
        reads: calls('hget') - scripts,
        writes: scripts,
        publishes: calls('publish') - scripts,
      };
    };

    // A move: read the table, then one script that checks, stores and publishes.
    expect(
      await count(() =>
        service.command(host.code, host.token, { op: 'play', action: { type: 'draw' } }),
      ),
    ).toEqual({ reads: 1, writes: 1, publishes: 0 });
    // A rejected move only reads.
    expect(
      await count(() =>
        service
          .command(host.code, guest.token, { op: 'play', action: { type: 'draw' } })
          .catch(() => {}),
      ),
    ).toEqual({ reads: 1, writes: 0, publishes: 0 });
    // A reaction reads the table and publishes, without storing anything.
    expect(
      await count(() => service.command(host.code, guest.token, { op: 'react', emoji: '🎉' })),
    ).toEqual({
      reads: 1,
      writes: 0,
      publishes: 1,
    });
    // A check that finds nothing due only reads.
    expect(await count(() => service.tick(host.code))).toEqual({
      reads: 1,
      writes: 0,
      publishes: 0,
    });
  });
});
