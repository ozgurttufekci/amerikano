import { describe, expect, it } from 'vitest';
import { createGame, viewFor, type GameState } from '../../src/engine';
import type { Snapshot } from '../../src/protocol';
import { BOT_QUIET_MS, OVERDUE_MS, looksStuck } from '../../src/client/stall';

const START = 1_000_000;

/** A table as seat 0 sees it: seat 0 is a person, seat 1 a person or a computer player. */
function table(options: { bot?: boolean; turnMs?: number } = {}): {
  state: GameState;
  snapshot: () => Snapshot;
} {
  const state = createGame({
    players: [{ bot: false }, { bot: options.bot ?? false }, { bot: false }],
    seed: [1, 2, 3, 4],
    now: START,
    config: { turnMs: options.turnMs ?? 90_000 },
  }).state;
  const snapshot = (): Snapshot => ({
    code: 'BCDF',
    version: 5,
    phase: state.status === 'over' ? 'finished' : 'playing',
    settings: { startingRound: 1, turnSeconds: 90 },
    seats: state.players.map((player, i) => ({
      name: `P${i}`,
      bot: player.bot,
      host: i === 0,
      away: false,
      left: false,
    })),
    you: 0,
    game: viewFor(state, 0),
    events: [],
    now: START,
  });
  return { state, snapshot };
}

describe('looksStuck', () => {
  it('is false in the lobby and once the game is over', () => {
    const { state, snapshot } = table();
    expect(
      looksStuck({ ...snapshot(), phase: 'lobby', game: null }, START + 10 ** 9, 10 ** 9),
    ).toBe(false);
    state.status = 'over';
    expect(looksStuck(snapshot(), START + 10 ** 9, 10 ** 9)).toBe(false);
  });

  it('waits for a person for as long as their time allows, and a little longer', () => {
    const { snapshot } = table();
    const deadline = snapshot().game!.turnDeadline!;
    expect(deadline).toBe(START + 90_000);
    expect(looksStuck(snapshot(), deadline - 1, 89_000)).toBe(false);
    expect(looksStuck(snapshot(), deadline + OVERDUE_MS, 98_000)).toBe(false);
    expect(looksStuck(snapshot(), deadline + OVERDUE_MS + 1, 98_001)).toBe(true);
  });

  it('never gives up on a person who has no timer', () => {
    const { snapshot } = table({ turnMs: 0 });
    expect(snapshot().game!.turnDeadline).toBeNull();
    expect(looksStuck(snapshot(), START + 10 ** 9, 10 ** 9)).toBe(false);
  });

  it('expects a computer player to keep moving', () => {
    const { state, snapshot } = table({ bot: true, turnMs: 0 });
    state.round.turn = 1;
    expect(looksStuck(snapshot(), START + 5_000, 5_000)).toBe(false);
    expect(looksStuck(snapshot(), START + 60_000, BOT_QUIET_MS)).toBe(false);
    expect(looksStuck(snapshot(), START + 60_000, BOT_QUIET_MS + 1)).toBe(true);
  });

  it('expects the same of a seat that the computer is playing for someone', () => {
    const { state, snapshot } = table({ turnMs: 0 });
    state.round.turn = 2;
    expect(looksStuck(snapshot(), START + 60_000, 60_000)).toBe(false);
    state.players[2].auto = true;
    expect(looksStuck(snapshot(), START + 60_000, 60_000)).toBe(true);
  });

  it('expects a steal to be settled when its time is up', () => {
    const { state, snapshot } = table({ turnMs: 0 });
    const card = state.round.discard[state.round.discard.length - 1];
    state.round.steal = { card, from: null, eligible: [1, 2], answers: {}, settleAt: null };
    // Nothing is due until the player to move has drawn.
    expect(looksStuck(snapshot(), START + 10 ** 6, 10 ** 6)).toBe(false);
    state.round.steal.settleAt = START + 4_000;
    expect(looksStuck(snapshot(), START + 4_000 + OVERDUE_MS, 1_000)).toBe(false);
    expect(looksStuck(snapshot(), START + 4_001 + OVERDUE_MS, 1_000)).toBe(true);
  });

  it('expects the next round to start when the break is over', () => {
    const { state, snapshot } = table();
    state.status = 'roundEnd';
    state.nextRoundAt = START + 15_000;
    expect(looksStuck(snapshot(), START + 15_000 + OVERDUE_MS, 20_000)).toBe(false);
    expect(looksStuck(snapshot(), START + 15_001 + OVERDUE_MS, 20_000)).toBe(true);
    // The turn timer of the round that has ended does not count.
    state.nextRoundAt = START + 500_000;
    expect(looksStuck(snapshot(), START + 400_000, 400_000)).toBe(false);
  });
});
