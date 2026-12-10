import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  EngineError,
  advance,
  applyAction,
  createGame,
  nextDue,
  readings,
  viewFor,
  type Action,
  type CardId,
  type GameState,
} from '../../src/engine';
import { checkInvariants, hiddenFrom } from './helpers';

const INSTANT = { turnMs: 0, stealMs: 0, botMs: 0, breakMs: 0, stallMs: Number.MAX_SAFE_INTEGER };
const bots = (n: number) => Array.from({ length: n }, () => ({ bot: true }));

interface Played {
  state: GameState;
  /** Turns taken in each round played. */
  turns: number[];
  starters: number[];
  winners: (number | null)[];
}

/** Plays a whole game between bots, checking the state after every step. */
function playBots(players: number, seed: number, firstRound = 1, maxTurnsPerRound = 4_000): Played {
  let state = createGame({
    players: bots(players),
    seed,
    now: 0,
    config: INSTANT,
    firstRound,
  }).state;
  const turns: number[] = [];
  const starters: number[] = [state.round.starter];
  const winners: (number | null)[] = [];
  let round = state.round.no;
  let steps = 0;

  while (state.status !== 'over') {
    const due = nextDue(state);
    if (due === null) throw new Error('A game between bots is waiting for a player');
    const next = advance(state, due, 1).state;
    if (next === state) throw new Error('advance made no progress');
    state = next;
    checkInvariants(state);

    if (++steps % 97 === 0 && state.status === 'playing') {
      const seat = steps % players;
      const json = JSON.stringify(viewFor(state, seat));
      for (const id of hiddenFrom(state, seat)) {
        if (json.includes(`"${id}"`)) throw new Error(`Seat ${seat} can see ${id}`);
      }
    }
    if (state.round.turns > maxTurnsPerRound) {
      throw new Error(`Round ${state.round.no} did not finish in ${maxTurnsPerRound} turns`);
    }
    if (state.round.no !== round) {
      round = state.round.no;
      starters.push(state.round.starter);
    }
    if (state.last && winners.length < state.last.no - firstRound + 1) {
      winners.push(state.last.winner);
      turns.push(state.round.turns);
    }
  }
  return { state, turns, starters, winners };
}

describe('games between bots', () => {
  for (const players of [2, 3, 4, 5, 6]) {
    it(`plays all 13 rounds with ${players} players and never makes an illegal move`, () => {
      for (const seed of [1, 2, 3]) {
        const { state, turns, starters } = playBots(players, seed * 1000 + players);
        expect(state.status).toBe('over');
        expect(state.botFaults).toBe(0);
        expect(turns).toHaveLength(13);
        expect(state.scores.every((row) => row !== null && row.length === players)).toBe(true);
        // The start moves one seat clockwise each round.
        expect(starters).toEqual(Array.from({ length: 13 }, (_, i) => i % players));
        if (process.env.SIM_STATS) {
          console.log(`${players} players, seed ${seed}: turns per round ${turns.join(' ')}`);
        }
      }
    });
  }

  it('scores each round as the leftover cards, doubled after a joker finish', () => {
    const { state } = playBots(4, 77);
    const last = state.last!;
    const factor = last.jokerFinish ? 2 : 1;
    last.penalties.forEach((penalty, seat) => {
      expect(penalty).toBe(seat === last.winner ? 0 : last.points[seat] * factor);
    });
    const totals = viewFor(state, 0).totals;
    expect(totals.reduce((a, b) => a + b, 0)).toBe(
      state.scores.reduce((sum, row) => sum + row!.reduce((a, b) => a + b, 0), 0),
    );
  });

  it('can start from a later round', () => {
    const { state, turns } = playBots(3, 5, 11);
    expect(turns).toHaveLength(3);
    expect(state.scores.slice(0, 10).every((row) => row === null)).toBe(true);
  });

  it('always reaches the end of a round, whatever the deal', () => {
    // Seeds that used to leave bots passing a card back and forth for ever,
    // or all stranded with one or two cards and nothing they could add to.
    for (const [players, seed] of [
      [2, 2002],
      [2, 3002],
      [3, 2003],
    ]) {
      const { state, turns } = playBots(players, seed);
      expect(state.status).toBe('over');
      expect(Math.max(...turns)).toBeLessThan(400);
    }
  });

  it('uses the steal rule', () => {
    let steals = 0;
    let state = createGame({ players: bots(4), seed: 99, now: 0, config: INSTANT }).state;
    while (state.status !== 'over') {
      const result = advance(state, nextDue(state)!, 1);
      state = result.state;
      steals += result.events.filter((event) => event.t === 'steal').length;
    }
    expect(steals).toBeGreaterThan(0);
  });
});

describe('random play', () => {
  /** A random action for a seat; often illegal, on purpose. */
  function randomAction(state: GameState, seat: number, pickInt: (n: number) => number): Action {
    const r = state.round;
    const hand = r.hands[seat];
    const some = (count: number): CardId[] => {
      const copy = [...hand];
      const out: CardId[] = [];
      for (let i = 0; i < count && copy.length > 0; i++) {
        out.push(copy.splice(pickInt(copy.length), 1)[0]);
      }
      return out;
    };
    const meldId = r.melds.length > 0 ? r.melds[pickInt(r.melds.length)].id : 'm1';
    switch (pickInt(12)) {
      case 0:
        return { type: 'draw' };
      case 1:
        return { type: 'take' };
      case 2:
      case 3:
      case 4:
        return { type: 'discard', card: hand[pickInt(Math.max(1, hand.length))] ?? 'AH0' };
      case 5:
        return { type: 'steal', want: pickInt(2) === 0 };
      case 6: {
        const cards = some(3 + pickInt(3));
        const [reading] = readings(cards);
        return { type: 'open', melds: [reading ?? { kind: 'set', cards }] };
      }
      case 7: {
        const cards = some(3 + pickInt(2));
        const [reading] = readings(cards);
        return { type: 'meld', meld: reading ?? { kind: 'run', cards, lo: 1 + pickInt(12) } };
      }
      case 8:
        return { type: 'layoff', meldId, cards: some(1 + pickInt(2)) };
      case 9:
        return { type: 'swap', meldId, card: hand[pickInt(Math.max(1, hand.length))] ?? 'AH0' };
      case 10:
        return { type: 'ready' };
      default:
        return { type: 'finish', melds: [{ kind: 'set', cards: some(3) }], discard: some(1)[0] };
    }
  }

  it('either rejects an action cleanly or leaves a consistent state', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2 ** 31 - 1 }),
        fc.integer({ min: 2, max: 6 }),
        fc.integer({ min: 1, max: 13 }),
        fc.array(fc.integer({ min: 0, max: 2 ** 30 }), { minLength: 50, maxLength: 400 }),
        (seed, players, firstRound, noise) => {
          const humans = Array.from({ length: players }, (_, i) => ({ bot: i % 2 === 1 }));
          const config = { turnMs: 5_000, stealMs: 500, botMs: 100, breakMs: 300, stallMs: 60_000 };
          let state = createGame({ players: humans, seed, now: 0, config, firstRound }).state;
          let now = 0;
          let cursor = 0;
          const pickInt = (n: number) => noise[cursor++ % noise.length] % n;

          for (let i = 0; i < noise.length && state.status !== 'over'; i++) {
            now += pickInt(700);
            if (pickInt(3) === 0) {
              state = advance(state, now).state;
            } else {
              // Mostly the player to move, sometimes anyone.
              const seat = pickInt(4) === 0 ? pickInt(players) : state.round.turn;
              const before = JSON.stringify(state);
              try {
                state = applyAction(state, seat, randomAction(state, seat, pickInt), now).state;
              } catch (error) {
                expect(error).toBeInstanceOf(EngineError);
                expect(JSON.stringify(state)).toBe(before);
              }
            }
            checkInvariants(state);
          }
          expect(state.botFaults).toBe(0);
        },
      ),
      { numRuns: 150 },
    );
  });
});
