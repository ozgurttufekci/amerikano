import { describe, expect, it } from 'vitest';
import type { CardId } from '../../src/engine';
import {
  CODE_ALPHABET,
  parseCode,
  parseCommand,
  parseName,
  parseSettings,
  type Command,
  type Snapshot,
} from '../../src/protocol';
import { ApiError, RoomService, hashToken } from '../../src/server/rooms';
import { MemoryStore, type RoomDoc, type RoomMessage } from '../../src/server/store';

const GAME = { botMs: 1_000, stealMs: 4_000, breakMs: 10_000, stallMs: 20_000 };

function setup(options: { seed?: number[] } = {}) {
  const clock = { now: 1_000_000 };
  const store = new MemoryStore(() => clock.now);
  const service = new RoomService(store, {
    now: () => clock.now,
    gameConfig: GAME,
    seed: options.seed ?? [7],
  });
  return { clock, store, service };
}

async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof ApiError) return error.code;
    throw error;
  }
  return 'no error';
}

/** A table with the given human players (the first is host) and bots, optionally started. */
async function table(names: string[], bots = 0, start = false) {
  const env = setup();
  const { service } = env;
  const host = await service.create(names[0]);
  const tokens = [host.token];
  for (const name of names.slice(1)) tokens.push((await service.join(host.code, name)).token);
  for (let i = 0; i < bots; i++) await service.command(host.code, host.token, { op: 'addBot' });
  if (start) await service.command(host.code, host.token, { op: 'start' });
  const send = (seat: number, command: Command) =>
    service.command(host.code, tokens[seat], command);
  const room = async () => (await env.store.get(host.code)) as RoomDoc;
  return { ...env, code: host.code, tokens, send, room };
}

describe('input checks', () => {
  it('normalises table codes', () => {
    expect(parseCode(' bcdf ')).toBe('BCDF');
    expect(parseCode('BCD')).toBeNull();
    expect(parseCode('ABCD')).toBeNull();
    expect(parseCode('BCDFG')).toBeNull();
    expect(parseCode(1234)).toBeNull();
  });

  it('cleans up names', () => {
    expect(parseName('  Özgür   Tüfekçi ')).toBe('Özgür Tüfekçi');
    expect(parseName('a\u0000b\u200bc\n')).toBe('abc');
    expect(parseName('   ')).toBeNull();
    expect(parseName(42)).toBeNull();
    expect(Array.from(parseName('x'.repeat(40))!)).toHaveLength(16);
  });

  it('accepts only known settings', () => {
    expect(parseSettings({ startingRound: 13, turnSeconds: 0 })).toEqual({
      startingRound: 13,
      turnSeconds: 0,
    });
    expect(parseSettings({ startingRound: 14 })).toBeNull();
    expect(parseSettings({ startingRound: 1.5 })).toBeNull();
    expect(parseSettings({ turnSeconds: 30 })).toBeNull();
    expect(parseSettings('x')).toBeNull();
  });

  it('accepts only known commands', () => {
    expect(parseCommand({ op: 'start', extra: 1 })).toEqual({ op: 'start' });
    expect(parseCommand({ op: 'react', emoji: '🎉' })).toEqual({ op: 'react', emoji: '🎉' });
    expect(parseCommand({ op: 'react', emoji: '<b>' })).toBeNull();
    expect(parseCommand({ op: 'removeSeat', seat: 9 })).toBeNull();
    expect(parseCommand({ op: 'auto', seat: 1, on: 'yes' })).toBeNull();
    expect(parseCommand({ op: 'play' })).toBeNull();
    expect(parseCommand({ op: 'play', action: { type: 'draw' } })).toMatchObject({ op: 'play' });
    expect(parseCommand({ op: 'hack' })).toBeNull();
    expect(parseCommand(null)).toBeNull();
  });
});

describe('creating and joining', () => {
  it('creates a table with a code, a secret token and the creator as host', async () => {
    const { service, store } = setup();
    const { code, token, snapshot } = await service.create('  Ada ');
    expect(code).toHaveLength(4);
    for (const letter of code) expect(CODE_ALPHABET).toContain(letter);
    expect(token.length).toBeGreaterThanOrEqual(20);
    expect(snapshot).toMatchObject({ phase: 'lobby', you: 0, game: null });
    expect(snapshot.seats).toEqual([
      { name: 'Ada', bot: false, host: true, away: false, left: false },
    ]);
    // Only a hash of the token is stored.
    const stored = JSON.stringify(await store.get(code));
    expect(stored).not.toContain(token);
    expect(stored).toContain(hashToken(token));
  });

  it('seats up to six players and keeps names apart', async () => {
    const { service, code, send } = await table(['Ada', 'Leo']);
    const again = await service.join(code, 'ada');
    expect(again.snapshot.seats.map((s) => s.name)).toEqual(['Ada', 'Leo', 'ada 2']);
    expect(again.snapshot.you).toBe(2);
    await send(0, { op: 'addBot' });
    await send(0, { op: 'addBot' });
    const full = await send(0, { op: 'addBot' });
    // Bots take names nobody at the table is using.
    expect(full!.seats.slice(3).map((s) => s.name)).toEqual(['Bora', 'Cem', 'Defne']);
    expect(await codeOf(() => service.join(code, 'Late'))).toBe('room_full');
    expect(await codeOf(() => send(0, { op: 'addBot' }))).toBe('room_full');
  });

  it('refuses a missing name, an unknown table and a game in progress', async () => {
    const { service, code } = await table(['Ada', 'Leo'], 0, true);
    expect(await codeOf(() => service.create('  '))).toBe('name_required');
    expect(await codeOf(() => service.join(code, ''))).toBe('name_required');
    expect(await codeOf(() => service.join('ZZZZ', 'Mia'))).toBe('not_found');
    expect(await codeOf(() => service.join(code, 'Mia'))).toBe('in_progress');
  });

  it('tells anyone with the code who is at the table, and nothing more', async () => {
    const { service, code } = await table(['Ada', 'Leo'], 1);
    expect(await service.info(code)).toEqual({
      code,
      phase: 'lobby',
      seats: [
        { name: 'Ada', bot: false },
        { name: 'Leo', bot: false },
        { name: 'Bora', bot: true },
      ],
    });
    expect(await service.info('ZZZZ')).toBeNull();
  });
});

describe('the lobby', () => {
  it('lets only the host change settings, add bots, remove seats and start', async () => {
    const { send } = await table(['Ada', 'Leo']);
    expect(await codeOf(() => send(1, { op: 'addBot' }))).toBe('not_host');
    expect(await codeOf(() => send(1, { op: 'start' }))).toBe('not_host');
    expect(await codeOf(() => send(1, { op: 'removeSeat', seat: 0 }))).toBe('not_host');
    expect(await codeOf(() => send(1, { op: 'settings', settings: { turnSeconds: 0 } }))).toBe(
      'not_host',
    );
    const changed = await send(0, {
      op: 'settings',
      settings: { startingRound: 5, turnSeconds: 45 },
    });
    expect(changed!.settings).toEqual({ startingRound: 5, turnSeconds: 45 });
  });

  it('rejects an unknown token', async () => {
    const { service, code } = await table(['Ada', 'Leo']);
    expect(await codeOf(() => service.command(code, 'not-a-real-token-123', { op: 'start' }))).toBe(
      'unauthorized',
    );
  });

  it('needs two seats to start', async () => {
    const { send } = await table(['Ada']);
    expect(await codeOf(() => send(0, { op: 'start' }))).toBe('not_enough_players');
    await send(0, { op: 'addBot' });
    expect((await send(0, { op: 'start' }))!.phase).toBe('playing');
  });

  it('removes a seat and lets the removed player back in only by joining again', async () => {
    const { service, code, send, tokens } = await table(['Ada', 'Leo', 'Mia']);
    const after = await send(0, { op: 'removeSeat', seat: 1 });
    expect(after!.seats.map((s) => s.name)).toEqual(['Ada', 'Mia']);
    expect(await codeOf(() => send(1, { op: 'leave' }))).toBe('unauthorized');
    // Mia moved down a seat and still gets her own view.
    const mia = await service.command(code, tokens[2], { op: 'react', emoji: '👍' });
    expect(mia!.you).toBe(1);
    expect(await codeOf(() => send(0, { op: 'removeSeat', seat: 0 }))).toBe('not_allowed');
  });

  it('passes the host on when the host leaves, and closes the table with the last person', async () => {
    const { service, code, send, store } = await table(['Ada', 'Leo'], 1);
    expect(await send(0, { op: 'leave' })).toBeNull();
    const room = (await store.get(code))!;
    expect(room.seats.map((s) => s.name)).toEqual(['Leo', 'Bora']);
    expect(room.host).toBe(0);
    expect(await codeOf(() => send(0, { op: 'start' }))).toBe('unauthorized');

    expect(await send(1, { op: 'leave' })).toBeNull();
    expect(await store.get(code)).toBeNull();
    expect(await service.info(code)).toBeNull();
  });
});

describe('playing', () => {
  it('deals a game in which each player sees only their own cards', async () => {
    const { service, room, tokens } = await table(['Ada', 'Leo', 'Mia'], 0, true);
    const doc = await room();
    const hands = doc.game!.round.hands;
    const views = tokens.map((_, seat) => service.snapshot(doc, seat));
    views.forEach((view, seat) => {
      expect(view.game!.hand).toEqual(hands[seat]);
      const json = JSON.stringify(view);
      const hidden: CardId[] = [
        ...doc.game!.round.stock,
        ...hands.filter((_, i) => i !== seat).flat(),
      ];
      for (const id of hidden) expect(json).not.toContain(`"${id}"`);
      expect(json).not.toContain('tokenHash');
      expect(json).not.toContain('rng');
    });
  });

  it('starts with the host, at the chosen round, with the chosen timer', async () => {
    const { send, clock } = await table(['Ada', 'Leo']);
    await send(0, { op: 'settings', settings: { startingRound: 6, turnSeconds: 45 } });
    const snapshot = (await send(0, { op: 'start' })) as Snapshot;
    expect(snapshot.game).toMatchObject({ roundNo: 6, turn: 0, turnMs: 45_000 });
    expect(snapshot.game!.turnDeadline).toBe(clock.now + 45_000);
    expect(await codeOf(() => send(0, { op: 'settings', settings: { turnSeconds: 0 } }))).toBe(
      'not_in_lobby',
    );
    expect(await codeOf(() => send(0, { op: 'start' }))).toBe('not_in_lobby');
  });

  it('applies moves and reports rule errors by code', async () => {
    const { send } = await table(['Ada', 'Leo'], 0, true);
    expect(await codeOf(() => send(1, { op: 'play', action: { type: 'draw' } }))).toBe(
      'not_your_turn',
    );
    const drawn = (await send(0, { op: 'play', action: { type: 'draw' } }))!;
    expect(drawn.game!.hand).toHaveLength(14);
    expect(drawn.events.map((e) => e.t)).toEqual(['draw']);
    expect(await codeOf(() => send(0, { op: 'play', action: { type: 'draw' } }))).toBe(
      'wrong_phase',
    );
    const card = drawn.game!.hand[0];
    const after = (await send(0, { op: 'play', action: { type: 'discard', card } }))!;
    expect(after.game!.turn).toBe(1);
    expect(await codeOf(() => send(0, { op: 'play', action: { type: 'bogus' } as never }))).toBe(
      'not_your_turn',
    );
  });

  it('hides a drawn card from the other players', async () => {
    const { service, send, room } = await table(['Ada', 'Leo'], 0, true);
    const mine = (await send(0, { op: 'play', action: { type: 'draw' } }))!;
    const card = mine.events[0].t === 'draw' ? mine.events[0].card : null;
    expect(card).toBe(mine.game!.drawn);
    const doc = await room();
    const theirs = service.snapshot(doc, 1, [{ t: 'draw', seat: 0, from: 'stock', card }]);
    expect(theirs.events[0]).toMatchObject({ card: null });
  });

  it('does not lose a move when another write lands first', async () => {
    const { service, store, code, tokens } = await table(['Ada', 'Leo'], 0, true);
    // Make the first write of the next command fail, as if another instance had got in first.
    const replace = store.replace.bind(store);
    let failures = 1;
    store.replace = async (room, expected, events) => {
      if (failures-- > 0) {
        const current = (await store.get(code))!;
        current.version++;
        await replace(current, current.version - 1, []);
        return false;
      }
      return replace(room, expected, events);
    };
    const snapshot = (await service.command(code, tokens[0], {
      op: 'play',
      action: { type: 'draw' },
    }))!;
    expect(snapshot.game!.hand).toHaveLength(14);
    const stored = (await store.get(code))!;
    expect(stored.version).toBe(snapshot.version);
    expect(stored.game!.round.hands[0]).toHaveLength(14);
  });

  it('gives up cleanly when it can never get its write in', async () => {
    const { service, store, code, tokens } = await table(['Ada', 'Leo'], 0, true);
    store.replace = async () => false;
    expect(
      await codeOf(() =>
        service.command(code, tokens[0], { op: 'play', action: { type: 'draw' } }),
      ),
    ).toBe('conflict');
  });
});

describe('timers', () => {
  it('moves the bots when their time comes', async () => {
    const { service, send, clock, code, room } = await table(['Ada'], 2, true);
    const drawn = (await send(0, { op: 'play', action: { type: 'take' } }))!;
    await send(0, { op: 'play', action: { type: 'discard', card: drawn.game!.hand[0] } });
    expect((await room()).game!.round.turn).toBe(1);
    expect(service.nextWake(await room())).toBe(clock.now + GAME.botMs);

    // Nothing happens early.
    clock.now += GAME.botMs - 1;
    const before = (await room()).version;
    await service.tick(code);
    expect((await room()).version).toBe(before);

    for (let i = 0; i < 40 && (await room()).game!.round.turn !== 0; i++) {
      clock.now = service.nextWake(await room())!;
      await service.tick(code);
    }
    const doc = await room();
    expect(doc.game!.round.turn).toBe(0);
    expect(doc.game!.botFaults).toBe(0);
    expect(doc.version).toBeGreaterThan(before);
  });

  it('plays a turn for a player who runs out of time', async () => {
    const { service, clock, code, room } = await table(['Ada', 'Leo'], 0, true);
    clock.now += 90_000;
    await service.tick(code);
    const doc = await room();
    expect(doc.game!.round.turn).toBe(1);
    expect(doc.game!.players[0].missed).toBe(1);
  });

  it('pauses instead when nobody was connected to see the time run out', async () => {
    const { service, clock, code, room } = await table(['Ada', 'Leo'], 0, true);
    clock.now += 90_000 + 3_600_000;
    await service.tick(code);
    const doc = await room();
    expect(doc.game!.round.turn).toBe(0);
    expect(doc.game!.players[0].missed).toBe(0);
    expect(doc.game!.round.turnDeadline).toBe(clock.now + 90_000);
  });

  it('offers a rematch to the host once the game is over', async () => {
    const { store, service, code, send, room } = await table(['Ada', 'Leo'], 0, true);
    expect(await codeOf(() => send(0, { op: 'rematch' }))).toBe('not_finished');

    const doc = await room();
    doc.game!.status = 'over';
    await store.replace({ ...doc, version: doc.version + 1 }, doc.version, []);
    expect(await codeOf(() => send(1, { op: 'rematch' }))).toBe('not_host');
    expect(await codeOf(() => send(0, { op: 'play', action: { type: 'draw' } }))).toBe(
      'not_playing',
    );

    const again = (await send(0, { op: 'rematch' }))!;
    expect(again).toMatchObject({ phase: 'lobby', game: null });
    expect(again.seats.map((s) => s.name)).toEqual(['Ada', 'Leo']);
    expect((await service.info(code))!.phase).toBe('lobby');
    expect((await send(0, { op: 'start' }))!.phase).toBe('playing');
  });
});

describe('presence', () => {
  it('marks a seat away once its connection has been gone for a while', async () => {
    const { service, clock, code, tokens, room } = await table(['Ada', 'Leo']);
    await service.connect(code, tokens[0], 'c1');
    await service.connect(code, tokens[1], 'c2');
    expect((await room()).seats.map((s) => s.away)).toEqual([false, false]);

    await service.disconnect(code, hashToken(tokens[1]), 'c2');
    clock.now += 19_000;
    await service.tick(code);
    expect((await room()).seats[1].away).toBe(false);
    clock.now += 1_000;
    await service.tick(code);
    expect((await room()).seats.map((s) => s.away)).toEqual([false, true]);

    await service.connect(code, tokens[1], 'c3');
    const back = (await room()).seats[1];
    expect(back.away).toBe(false);
    expect(back.conns.map((conn) => conn.id)).toEqual(['c3']);
  });

  it('keeps a seat present when a stream that has been replaced closes', async () => {
    const { service, clock, code, tokens, room } = await table(['Ada', 'Leo']);
    await service.connect(code, tokens[0], 'old');
    await service.connect(code, tokens[0], 'new');
    await service.disconnect(code, hashToken(tokens[0]), 'old');
    const seat = (await room()).seats[0];
    expect(seat.conns.map((conn) => conn.id)).toEqual(['new']);
    expect(seat.goneAt).toBeNull();

    // Closing it a second time, or closing a stream that was never recorded, changes nothing.
    const version = (await room()).version;
    await service.disconnect(code, hashToken(tokens[0]), 'old');
    await service.disconnect(code, hashToken(tokens[0]), 'unknown');
    expect((await room()).version).toBe(version);
    clock.now += 60_000;
    await service.tick(code);
    expect((await room()).seats[0].away).toBe(false);
  });

  it('keeps a seat present for as long as any of its streams is open', async () => {
    // Two tabs: closing the one that was opened last must not make the player look away.
    const { service, clock, code, tokens, room } = await table(['Ada', 'Leo']);
    await service.connect(code, tokens[0], 'tab1');
    clock.now += 1_000;
    await service.connect(code, tokens[0], 'tab2');
    await service.disconnect(code, hashToken(tokens[0]), 'tab2');
    clock.now += 60_000;
    await service.tick(code);
    expect((await room()).seats[0]).toMatchObject({ away: false, goneAt: null });

    await service.disconnect(code, hashToken(tokens[0]), 'tab1');
    expect((await room()).seats[0].goneAt).toBe(clock.now);
    clock.now += 20_000;
    await service.tick(code);
    expect((await room()).seats[0].away).toBe(true);
  });

  it('treats a stream whose close was never recorded as closed after its lease', async () => {
    const { service, clock, code, tokens, room } = await table(['Ada', 'Leo']);
    await service.connect(code, tokens[0], 'c1');
    expect(service.nextWake(await room())).toBe(clock.now + 20_000);
    clock.now += 200_000;
    await service.connect(code, tokens[0], 'c2');
    // The first stream's lease runs out; the second keeps the seat present.
    clock.now += 130_000;
    await service.tick(code);
    const seat = (await room()).seats[0];
    expect(seat.conns.map((conn) => conn.id)).toEqual(['c2']);
    expect(seat.away).toBe(false);

    clock.now += 200_000;
    await service.tick(code);
    expect((await room()).seats[0]).toMatchObject({ away: true, conns: [] });
  });

  it('remembers only a handful of streams per seat', async () => {
    const { service, code, tokens, room } = await table(['Ada', 'Leo']);
    for (let i = 0; i < 9; i++) await service.connect(code, tokens[0], `c${i}`);
    expect((await room()).seats[0].conns.map((conn) => conn.id)).toEqual([
      'c3',
      'c4',
      'c5',
      'c6',
      'c7',
      'c8',
    ]);
  });

  it('survives a disconnect for a table that no longer exists', async () => {
    const { service } = setup();
    await expect(service.disconnect('ZZZZ', 'x', 'c')).resolves.toBeUndefined();
    expect(await service.tick('ZZZZ')).toBeNull();
  });
});

describe('a write whose answer was lost', () => {
  it('is not applied a second time', async () => {
    const { service, store, code, tokens, room } = await table(['Ada', 'Leo']);
    // The store saves the change but reports failure, as when the
    // connection drops before the answer arrives.
    const replace = store.replace.bind(store);
    let lose = true;
    store.replace = async (...args: Parameters<typeof replace>) => {
      const ok = await replace(...args);
      if (lose && ok) {
        lose = false;
        return false;
      }
      return ok;
    };

    const after = (await service.command(code, tokens[0], { op: 'addBot' }))!;
    expect(after.seats.map((seat) => seat.bot)).toEqual([false, false, true]);
    expect(after.seats).toHaveLength(3);
    expect((await room()).seats).toHaveLength(3);
    expect((await room()).version).toBe(after.version);
  });

  it('does not turn a move that was made into an error', async () => {
    const { service, store, code, tokens, room } = await table(['Ada', 'Leo'], 0, true);
    const replace = store.replace.bind(store);
    let lose = true;
    store.replace = async (...args: Parameters<typeof replace>) => {
      const ok = await replace(...args);
      if (lose && ok) {
        lose = false;
        return false;
      }
      return ok;
    };

    const drawn = (await service.command(code, tokens[0], {
      op: 'play',
      action: { type: 'draw' },
    }))!;
    expect(drawn.game!.hand).toHaveLength(14);
    expect(drawn.events.map((event) => event.t)).toEqual(['draw']);
    expect((await room()).game!.round.hands[0]).toHaveLength(14);
  });

  it('still retries when someone else changed the table', async () => {
    const { service, store, code, tokens, room } = await table(['Ada', 'Leo']);
    // Another change lands between the read and the write.
    const replace = store.replace.bind(store);
    let racing = true;
    store.replace = async (...args: Parameters<typeof replace>) => {
      if (racing) {
        racing = false;
        await service.command(code, tokens[0], { op: 'settings', settings: { turnSeconds: 45 } });
      }
      return replace(...args);
    };
    const after = (await service.command(code, tokens[0], { op: 'addBot' }))!;
    expect(after.seats).toHaveLength(3);
    expect(after.settings.turnSeconds).toBe(45);
    expect((await room()).seats).toHaveLength(3);
  });

  it('counts a table as closed when the answer to closing it was lost', async () => {
    const { service, store, code, tokens } = await table(['Ada']);
    const remove = store.remove.bind(store);
    store.remove = async (...args: Parameters<typeof remove>) => {
      await remove(...args);
      return false;
    };
    expect(await service.command(code, tokens[0], { op: 'leave' })).toBeNull();
    expect(await store.get(code)).toBeNull();
  });
});

describe('closing a table', () => {
  it('tells listeners that the table is gone', async () => {
    const { store, code, send } = await table(['Ada']);
    const seen: RoomMessage[] = [];
    await store.subscribe(code, (message) => seen.push(message));
    expect(await send(0, { op: 'leave' })).toBeNull();
    await Promise.resolve();
    expect(seen).toEqual([{ kind: 'gone' }]);
    expect(await store.get(code)).toBeNull();
  });

  it('does not delete a table that someone joined in the meantime', async () => {
    const { service, store, code, tokens } = await table(['Ada']);
    // Leo's join lands after Ada's leave has read the table and before it deletes it.
    const read = store.get.bind(store);
    let pending = true;
    store.get = async (target: string) => {
      const doc = await read(target);
      if (pending) {
        pending = false;
        await service.join(code, 'Leo');
      }
      return doc;
    };

    expect(await service.command(code, tokens[0], { op: 'leave' })).toBeNull();
    const after = (await read(code))!;
    expect(after.seats.map((seat) => seat.name)).toEqual(['Leo']);
    expect(after.host).toBe(0);
    expect(await codeOf(() => service.command(code, tokens[0], { op: 'start' }))).toBe(
      'unauthorized',
    );
  });

  it('deletes only the version it was asked to delete', async () => {
    const { store, code, room } = await table(['Ada']);
    const version = (await room()).version;
    expect(await store.remove(code, version - 1)).toBe(false);
    expect(await store.get(code)).not.toBeNull();
    expect(await store.remove(code, version)).toBe(true);
    expect(await store.remove(code, version)).toBe(false);
  });
});

describe('handing a seat to the computer', () => {
  it('is for the host, and only once the player is away or holding things up', async () => {
    const { service, clock, code, tokens, send, room } = await table(
      ['Ada', 'Leo', 'Mia'],
      0,
      true,
    );
    await service.connect(code, tokens[1], 'c');
    expect(await codeOf(() => send(0, { op: 'auto', seat: 1, on: true }))).toBe('not_allowed');
    expect(await codeOf(() => send(2, { op: 'auto', seat: 1, on: true }))).toBe('not_host');
    expect(await codeOf(() => send(0, { op: 'auto', seat: 0, on: true }))).toBe('not_allowed');

    await service.disconnect(code, hashToken(tokens[1]), 'c');
    clock.now += 20_000;
    await service.tick(code);
    const handed = (await send(0, { op: 'auto', seat: 1, on: true }))!;
    expect(handed.game!.players[1].auto).toBe(true);

    // The player cannot move while the computer has the seat, and only they can take it back.
    expect(await codeOf(() => send(1, { op: 'play', action: { type: 'steal', want: true } }))).toBe(
      'not_allowed',
    );
    expect(await codeOf(() => send(0, { op: 'auto', seat: 1, on: false }))).toBe('not_allowed');
    const back = (await send(1, { op: 'auto', seat: 1, on: false }))!;
    expect(back.game!.players[1].auto).toBe(false);
    expect((await room()).game!.players[1].auto).toBe(false);
  });

  it('is allowed for a player whose turn has run for two minutes', async () => {
    const { service, code, tokens, clock, send } = await table(['Ada', 'Leo'], 0, false);
    await send(0, { op: 'settings', settings: { turnSeconds: 0 } });
    await send(0, { op: 'start' });
    // Leo is connected, so he is not away: only the slow turn can justify it.
    await service.connect(code, tokens[1], 'c');
    const drawn = (await send(0, { op: 'play', action: { type: 'take' } }))!;
    await send(0, { op: 'play', action: { type: 'discard', card: drawn.game!.hand[0] } });
    clock.now += 119_000;
    expect(await codeOf(() => send(0, { op: 'auto', seat: 1, on: true }))).toBe('not_allowed');
    clock.now += 2_000;
    expect((await send(0, { op: 'auto', seat: 1, on: true }))!.game!.players[1].auto).toBe(true);
  });
});

describe('leaving a game', () => {
  it('leaves the seat to the computer and passes the host on', async () => {
    const { send, room } = await table(['Ada', 'Leo', 'Mia'], 0, true);
    expect(await send(0, { op: 'leave' })).toBeNull();
    const doc = await room();
    expect(doc.seats[0]).toMatchObject({ left: true, tokenHash: '' });
    expect(doc.game!.players[0].auto).toBe(true);
    expect(doc.host).toBe(1);
    expect(await codeOf(() => send(0, { op: 'play', action: { type: 'draw' } }))).toBe(
      'unauthorized',
    );
  });

  it('closes the table when the last person leaves', async () => {
    const { send, store, code } = await table(['Ada'], 2, true);
    await send(0, { op: 'leave' });
    expect(await store.get(code)).toBeNull();
  });
});

describe('reactions', () => {
  it('reach everyone listening without changing the table, and are rate limited', async () => {
    const { store, code, send, clock, room } = await table(['Ada', 'Leo']);
    const seen: RoomMessage[] = [];
    const stop = await store.subscribe(code, (message) => seen.push(message));
    const version = (await room()).version;
    await send(1, { op: 'react', emoji: '🎉' });
    await Promise.resolve();
    expect(seen).toEqual([{ kind: 'fx', reaction: { seat: 1, emoji: '🎉', at: clock.now } }]);
    expect((await room()).version).toBe(version);
    expect(await codeOf(() => send(1, { op: 'react', emoji: '🎉' }))).toBe('too_many_requests');
    clock.now += 1_200;
    await send(1, { op: 'react', emoji: '👏' });
    stop();
  });
});
