import { describe, expect, it } from 'vitest';
import {
  EngineError,
  advance,
  applyAction,
  contractFor,
  createGame,
  nextDue,
  redactEvent,
  setAuto,
  solveContract,
  solveFinish,
  viewFor,
  type Action,
  type GameState,
  type MeldSpec,
  type NewGameOptions,
} from '../../src/engine';
import { checkInvariants, hiddenFrom, pick, rig, type Rig } from './helpers';

const CONFIG = { turnMs: 60_000, stealMs: 4_000, botMs: 1_000, breakMs: 10_000, stallMs: 20_000 };
const T0 = 1_000_000;

const humans = (n: number) => Array.from({ length: n }, () => ({ bot: false }));

function start(n = 4, extra: Partial<NewGameOptions> = {}): GameState {
  return createGame({ players: humans(n), seed: 42, now: T0, config: CONFIG, ...extra }).state;
}

/** A game with the given hands; seat 0 is to move and has not drawn. */
function table(spec: Rig, extra: Partial<NewGameOptions> = {}): GameState {
  return rig(start(spec.hands.length, extra), spec);
}

function does(s: GameState, seat: number, action: Action, now = T0 + 1_000): GameState {
  const next = applyAction(s, seat, action, now).state;
  checkInvariants(next);
  return next;
}

function errorOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof EngineError) return error.code;
    throw error;
  }
  return 'no error';
}

const hand = (s: GameState, seat: number) => s.round.hands[seat];
const set = (s: GameState, seat: number, faces: string): MeldSpec => ({
  kind: 'set',
  cards: pick(hand(s, seat), faces),
});
const run = (s: GameState, seat: number, faces: string, lo: number): MeldSpec => ({
  kind: 'run',
  cards: pick(hand(s, seat), faces),
  lo,
});
const discard = (s: GameState, seat: number, face: string, now?: number): GameState =>
  does(s, seat, { type: 'discard', card: pick(hand(s, seat), face)[0] }, now);

/** Everyone who may steal the current discard declines. */
function passAll(state: GameState): GameState {
  let s = state;
  for (const seat of s.round.steal?.eligible ?? []) {
    if (s.round.steal && s.round.steal.answers[seat] === undefined) {
      s = does(s, seat, { type: 'steal', want: false });
    }
  }
  return s;
}

describe('dealing', () => {
  it('deals thirteen cards each and turns one up', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const s = start(n);
      const r = s.round;
      expect(r.hands.map((h) => h.length)).toEqual(new Array(n).fill(13));
      expect(r.discard).toHaveLength(1);
      expect(r.stock).toHaveLength((n >= 5 ? 162 : 108) - 13 * n - 1);
      expect([r.turn, r.phase, r.no]).toEqual([0, 'draw', 1]);
      checkInvariants(s);
    }
  });

  it('is reproducible from the seed', () => {
    expect(start(4).round.hands).toEqual(start(4).round.hands);
    expect(start(4, { seed: 43 }).round.hands).not.toEqual(start(4).round.hands);
  });

  it('can start at a later round and with another starter', () => {
    const s = start(3, { firstRound: 7, starter: 2 });
    expect([s.round.no, s.round.turn, s.firstRound]).toEqual([7, 2, 7]);
    expect(s.scores.every((row) => row === null)).toBe(true);
  });

  it('refuses fewer than two or more than six players', () => {
    expect(() => start(1)).toThrow();
    expect(() => start(7)).toThrow();
  });
});

describe('turns', () => {
  it('goes draw, then play, then passes clockwise on the discard', () => {
    let s = table({ hands: ['2H 9S KD', '3H', '4H', '5H'], draws: '6C' });
    s = does(s, 0, { type: 'draw' });
    expect(s.round.phase).toBe('play');
    expect(hand(s, 0)).toHaveLength(4);
    expect(s.round.drawn).toBe(pick(hand(s, 0), '6C')[0]);
    s = discard(s, 0, 'KD');
    expect([s.round.turn, s.round.phase, s.round.drawn]).toEqual([1, 'draw', null]);
    expect(viewFor(s, 1).discardTop?.slice(0, 2)).toBe('KD');
  });

  it('lets the player to move take the top discard instead of drawing', () => {
    let s = table({ hands: ['2H 9S', '3H', '4H'], discard: 'QC' });
    s = does(s, 0, { type: 'take' });
    expect(hand(s, 0).map((id) => id.slice(0, 2))).toContain('QC');
    expect(s.round.discard).toHaveLength(0);
    expect(errorOf(() => does(s, 0, { type: 'take' }))).toBe('wrong_phase');
  });

  it('rejects actions out of turn or in the wrong phase', () => {
    const s = table({ hands: ['2H 9S KD', '7H 7S 7D KC', '4H', '5H'] });
    expect(errorOf(() => does(s, 1, { type: 'draw' }))).toBe('not_your_turn');
    expect(errorOf(() => does(s, 1, { type: 'open', melds: [set(s, 1, '7H 7S 7D')] }))).toBe(
      'not_your_turn',
    );
    expect(errorOf(() => discard(s, 0, 'KD'))).toBe('wrong_phase');
    const drawn = does(s, 0, { type: 'draw' });
    expect(errorOf(() => does(drawn, 0, { type: 'draw' }))).toBe('wrong_phase');
    expect(errorOf(() => does(drawn, 0, { type: 'take' }))).toBe('wrong_phase');
  });

  it('rejects cards the player does not hold, and malformed input', () => {
    const s = does(table({ hands: ['2H 9S KD', '3H', '4H'] }), 0, { type: 'draw' });
    const theirs = hand(s, 1)[0];
    expect(errorOf(() => does(s, 0, { type: 'discard', card: theirs }))).toBe('card_not_in_hand');
    expect(errorOf(() => does(s, 0, { type: 'discard', card: 'ZZ9' }))).toBe('bad_action');
    expect(errorOf(() => does(s, 0, { type: 'discard', card: undefined as never }))).toBe(
      'bad_action',
    );
    expect(errorOf(() => does(s, 0, { type: 'dance' } as never))).toBe('bad_action');
    expect(errorOf(() => does(s, 0, null as never))).toBe('bad_action');
    expect(errorOf(() => does(s, 9, { type: 'draw' }))).toBe('bad_action');
  });

  it('never changes the state it was given', () => {
    const s = table({ hands: ['2H 9S KD', '3H', '4H'] });
    const before = JSON.stringify(s);
    does(s, 0, { type: 'draw' });
    errorOf(() => does(s, 1, { type: 'draw' }));
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('opening', () => {
  it('accepts exactly the contract and then allows only a discard', () => {
    let s = table({ hands: ['7H 7S 7D KC 2D', '3H', '4H'], draws: '9C' });
    s = does(s, 0, { type: 'draw' });
    s = does(s, 0, { type: 'open', melds: [set(s, 0, '7H 7S 7D')] });
    expect(s.round.opened).toEqual([true, false, false]);
    expect(s.round.melds).toHaveLength(1);
    expect(s.round.melds[0]).toMatchObject({ kind: 'set', rank: 7, owner: 0 });
    expect(hand(s, 0)).toHaveLength(3);

    const extra = { type: 'layoff', meldId: s.round.melds[0].id, cards: pick(hand(s, 0), 'KC') };
    expect(errorOf(() => does(s, 0, extra as Action))).toBe('opened_this_turn');
    expect(errorOf(() => does(s, 0, { type: 'open', melds: [] }))).toBe('already_opened');
    s = discard(s, 0, 'KC');
    expect(s.round.turn).toBe(1);
  });

  it('works in every round from 1 to 12 with a valid selection', () => {
    const openers: Record<number, string> = {
      1: '7H 7S 7D',
      2: '4H 5H 6H',
      3: '7H 7S 7D 4C 5C 6C',
      4: '7H 7S 7D 9H 9S 9D',
      5: '4C 5C 6C 9H 10H JH',
      6: '7H 7S 7D 7C',
      7: '4C 5C 6C 7C',
      8: '7H 7S 7D 7C 4C 5C 6C 7C',
      9: '7H 7S 7D 7C 9H 9S 9D 9C',
      10: '4C 5C 6C 7C 9H 10H JH QH',
      11: '4C 5C 6C 7C 8C',
      12: '4C 5C 6C 7C 8C 9H 10H JH QH KH',
    };
    for (let round = 1; round <= 12; round++) {
      let s = table({ hands: [`${openers[round]} 2D`, '3H', '4H'] }, { firstRound: round });
      s = does(s, 0, { type: 'draw' });
      const selection = pick(hand(s, 0), openers[round]);
      const [melds] = solveContract(selection, contractFor(round));
      s = does(s, 0, { type: 'open', melds });
      expect(s.round.opened[0], `round ${round}`).toBe(true);
      expect(s.round.melds).toHaveLength(contractFor(round).length);
    }
  });

  it('rejects melds that are valid but are not the contract', () => {
    let s = table({ hands: ['4H 5H 6H 7H 7S 7D 7C 2D', '3H', '4H'] });
    s = does(s, 0, { type: 'draw' });
    expect(errorOf(() => does(s, 0, { type: 'open', melds: [run(s, 0, '4H 5H 6H', 4)] }))).toBe(
      'contract_mismatch',
    );
    expect(errorOf(() => does(s, 0, { type: 'open', melds: [set(s, 0, '7H 7S 7D 7C')] }))).toBe(
      'contract_mismatch',
    );
    const two = [set(s, 0, '7H 7S 7D'), run(s, 0, '4H 5H 6H', 4)];
    expect(errorOf(() => does(s, 0, { type: 'open', melds: two }))).toBe('contract_mismatch');
  });

  it('rejects invalid melds with a clear error', () => {
    let s = table({ hands: ['7H 8S 7D X X X 2D', '3H', '4H'] });
    s = does(s, 0, { type: 'draw' });
    expect(errorOf(() => does(s, 0, { type: 'open', melds: [set(s, 0, '7H 8S 7D')] }))).toBe(
      'invalid_meld',
    );
    expect(errorOf(() => does(s, 0, { type: 'open', melds: [set(s, 0, 'X X X')] }))).toBe(
      'invalid_meld',
    );
    const twice = pick(hand(s, 0), '7H');
    const melds: MeldSpec[] = [
      { kind: 'set', cards: [twice[0], twice[0], pick(hand(s, 0), '7D')[0]] },
    ];
    expect(errorOf(() => does(s, 0, { type: 'open', melds }))).toBe('duplicate_cards');
  });

  it('accepts a joker in a run', () => {
    let s = table({ hands: ['4H X 6H 2D', '3H', '4H'] }, { firstRound: 2 });
    s = does(s, 0, { type: 'draw' });
    s = does(s, 0, { type: 'open', melds: [run(s, 0, '4H X 6H', 4)] });
    expect(s.round.melds[0]).toMatchObject({ kind: 'run', suit: 'H', lo: 4 });
  });

  it('needs a card left over for the discard', () => {
    let s = table({ hands: ['7H 7S', '3H', '4H'], draws: '7D' });
    s = does(s, 0, { type: 'draw' });
    expect(errorOf(() => does(s, 0, { type: 'open', melds: [set(s, 0, '7H 7S 7D')] }))).toBe(
      'must_keep_card',
    );
  });

  it('cannot be done before drawing', () => {
    const s = table({ hands: ['7H 7S 7D KC', '3H', '4H'] });
    expect(errorOf(() => does(s, 0, { type: 'open', melds: [set(s, 0, '7H 7S 7D')] }))).toBe(
      'wrong_phase',
    );
  });
});

/**
 * Seat 0 opened with a set of sevens on an earlier turn and has now drawn
 * again: it holds `rest` plus the card it just drew (`draws`).
 */
function afterOpening(
  rest: string,
  others: string[] = ['3H 9D', '4H 9C'],
  draws = '2C',
): GameState {
  let s = table({ hands: [`7H 7S 7D ${rest}`, ...others], draws: `KS ${draws}` });
  s = does(s, 0, { type: 'draw' });
  s = does(s, 0, { type: 'open', melds: [set(s, 0, '7H 7S 7D')] });
  s = discard(s, 0, 'KS');
  for (let seat = 1; seat < others.length + 1; seat++) {
    s = does(s, seat, { type: 'take' });
    s = discard(s, seat, 'KS');
  }
  return does(passAll(s), 0, { type: 'draw' });
}

describe('after opening', () => {
  it('allows new melds of three or more cards', () => {
    let s = afterOpening('4C 5C 6C QD 9D');
    s = does(s, 0, { type: 'meld', meld: run(s, 0, '4C 5C 6C', 4) });
    expect(s.round.melds).toHaveLength(2);
    expect(errorOf(() => does(s, 0, { type: 'meld', meld: set(s, 0, 'QD 2C') }))).toBe(
      'invalid_meld',
    );
  });

  it('allows adding to any meld on the table', () => {
    let s = afterOpening('7C 8D QD');
    const meldId = s.round.melds[0].id;
    s = does(s, 0, { type: 'layoff', meldId, cards: pick(hand(s, 0), '7C') });
    expect(s.round.melds[0].cards).toHaveLength(4);
    const bad = { type: 'layoff', meldId, cards: pick(hand(s, 0), '8D') } as Action;
    expect(errorOf(() => does(s, 0, bad))).toBe('cannot_lay_off');
    const unknown = { type: 'layoff', meldId: 'm99', cards: pick(hand(s, 0), '8D') } as Action;
    expect(errorOf(() => does(s, 0, unknown))).toBe('unknown_meld');
  });

  it('asks which end when a joker could go at either end of a run', () => {
    let s = afterOpening('4C 5C 6C X QD');
    s = does(s, 0, { type: 'meld', meld: run(s, 0, '4C 5C 6C', 4) });
    const meldId = s.round.melds[1].id;
    const cards = pick(hand(s, 0), 'X');
    expect(errorOf(() => does(s, 0, { type: 'layoff', meldId, cards }))).toBe('ambiguous_lay_off');
    expect(errorOf(() => does(s, 0, { type: 'layoff', meldId, cards, lo: 9 }))).toBe(
      'cannot_lay_off',
    );
    s = does(s, 0, { type: 'layoff', meldId, cards, lo: 3 });
    expect(s.round.melds[1]).toMatchObject({ lo: 3 });
    expect(s.round.melds[1].cards[0]).toBe(cards[0]);
  });

  it('lets a player take a joker by replacing it with the real card', () => {
    let s = afterOpening('4C X 6C 5C QD');
    s = does(s, 0, { type: 'meld', meld: run(s, 0, '4C X 6C', 4) });
    const meldId = s.round.melds[1].id;
    const [five] = pick(hand(s, 0), '5C');
    expect(
      errorOf(() => does(s, 0, { type: 'swap', meldId, card: pick(hand(s, 0), 'QD')[0] })),
    ).toBe('cannot_swap');
    s = does(s, 0, { type: 'swap', meldId, card: five });
    expect(s.round.melds[1].cards[1]).toBe(five);
    expect(hand(s, 0).some((id) => id.startsWith('X'))).toBe(true);
  });

  it('needs the player to have opened first', () => {
    let s = table({ hands: ['4C 5C 6C 2D KS', '3H', '4H'] });
    s = does(s, 0, { type: 'draw' });
    expect(errorOf(() => does(s, 0, { type: 'meld', meld: run(s, 0, '4C 5C 6C', 4) }))).toBe(
      'not_opened',
    );
  });

  it('does not allow melding the last card', () => {
    let s = afterOpening('4C 5C 6C 7C', undefined, '8C');
    s = does(s, 0, { type: 'meld', meld: run(s, 0, '4C 5C 6C', 4) });
    expect(hand(s, 0)).toHaveLength(2);
    const both = { type: 'layoff', meldId: s.round.melds[1].id, cards: hand(s, 0) } as Action;
    expect(errorOf(() => does(s, 0, both))).toBe('must_keep_card');
    s = does(s, 0, { type: 'layoff', meldId: s.round.melds[1].id, cards: pick(hand(s, 0), '7C') });
    expect(hand(s, 0)).toHaveLength(1);
  });
});

describe('ending a round', () => {
  it('is won by discarding the last card, and scores what the others hold', () => {
    let s = afterOpening('7C', ['X AH KS 10D 7C', '2H JD QC']);
    s = does(s, 0, { type: 'layoff', meldId: s.round.melds[0].id, cards: pick(hand(s, 0), '7C') });
    s = discard(s, 0, '2C');
    expect(s.status).toBe('roundEnd');
    expect(s.last).toMatchObject({ no: 1, winner: 0, jokerFinish: false });
    expect(s.last!.points).toEqual([0, 63, 22]);
    expect(s.last!.penalties).toEqual([0, 63, 22]);
    expect(s.scores[0]).toEqual([0, 63, 22]);
    expect(viewFor(s, 1).totals).toEqual([0, 63, 22]);
    expect(s.nextRoundAt).toBe(T0 + 1_000 + CONFIG.breakMs);
  });

  it("doubles everyone else's penalty when the winner goes out on a joker", () => {
    let s = afterOpening('7C', ['X AH KS 10D 7C', '2H JD QC'], 'X');
    s = does(s, 0, { type: 'layoff', meldId: s.round.melds[0].id, cards: pick(hand(s, 0), '7C') });
    s = discard(s, 0, 'X');
    expect(s.last).toMatchObject({ winner: 0, jokerFinish: true });
    expect(s.last!.points).toEqual([0, 63, 22]);
    expect(s.last!.penalties).toEqual([0, 126, 44]);
  });

  it('moves the start one seat clockwise each round, whoever won', () => {
    // Seat 0 starts round 1 and seat 2 wins it; seat 1 must start round 2.
    let s = table({ hands: ['2H 9S', '3H 4S', '7H 7S 7D 7C'], draws: '2S' });
    s = discard(does(s, 0, { type: 'draw' }), 0, '9S');
    s = discard(does(s, 1, { type: 'take' }), 1, '9S');
    s = does(s, 2, { type: 'take' });
    s = does(s, 2, { type: 'open', melds: [set(s, 2, '7H 7S 7D')] });
    s = discard(s, 2, '9S');
    s = discard(does(s, 0, { type: 'take' }), 0, '9S');
    s = discard(does(s, 1, { type: 'take' }), 1, '9S');
    s = does(s, 2, { type: 'take' });
    s = does(s, 2, { type: 'layoff', meldId: s.round.melds[0].id, cards: pick(hand(s, 2), '7C') });
    s = discard(s, 2, '9S');
    expect(s.last).toMatchObject({ no: 1, winner: 2 });
    expect(s.round.starter).toBe(0);

    const next = advance(s, s.nextRoundAt!).state;
    expect([next.round.no, next.round.starter, next.round.turn]).toEqual([2, 1, 1]);
  });

  it('starts the next round after the break, or sooner when everyone is ready', () => {
    let s = afterOpening('7C');
    s = does(s, 0, { type: 'layoff', meldId: s.round.melds[0].id, cards: pick(hand(s, 0), '7C') });
    s = discard(s, 0, '2C');
    const due = s.nextRoundAt!;
    expect(nextDue(s)).toBe(due);
    expect(advance(s, due - 1).state).toBe(s);

    const later = advance(s, due).state;
    checkInvariants(later);
    expect([later.status, later.round.no, later.round.starter, later.round.turn]).toEqual([
      'playing',
      2,
      1,
      1,
    ]);
    expect(later.round.hands.map((h) => h.length)).toEqual([13, 13, 13]);

    let ready = does(s, 0, { type: 'ready' });
    ready = does(ready, 1, { type: 'ready' });
    expect(ready.status).toBe('roundEnd');
    ready = does(ready, 2, { type: 'ready' });
    expect([ready.status, ready.round.no]).toEqual(['playing', 2]);
    expect(errorOf(() => does(ready, 0, { type: 'ready' }))).toBe('not_between_rounds');
    expect(errorOf(() => does(s, 0, { type: 'draw' }))).toBe('between_rounds');
  });
});

describe('round 13: finish from hand', () => {
  const HAND = '7H 7S 7D 9H 9S 9D 4C 5C 6C 7C JH QH KH';

  it('has no opening, melds or lay-offs', () => {
    let s = table({ hands: [`${HAND}`, '3H', '4H'], draws: '2D' }, { firstRound: 13 });
    s = does(s, 0, { type: 'draw' });
    expect(errorOf(() => does(s, 0, { type: 'open', melds: [set(s, 0, '7H 7S 7D')] }))).toBe(
      'no_melds_in_final_round',
    );
    expect(errorOf(() => does(s, 0, { type: 'meld', meld: set(s, 0, '7H 7S 7D') }))).toBe(
      'no_melds_in_final_round',
    );
  });

  it('is won by melding the whole hand and discarding the last card', () => {
    let s = table({ hands: [`${HAND}`, '3H AD', '4H'], draws: '2D' }, { firstRound: 13 });
    s = does(s, 0, { type: 'draw' });
    const [last] = pick(hand(s, 0), '2D');
    const melds = solveFinish(hand(s, 0).filter((id) => id !== last))!;
    expect(melds).not.toBeNull();

    const short = { type: 'finish', melds: melds.slice(1), discard: last } as Action;
    expect(errorOf(() => does(s, 0, short))).toBe('finish_incomplete');

    s = does(s, 0, { type: 'finish', melds, discard: last });
    expect(s.status).toBe('over');
    expect(s.last).toMatchObject({ no: 13, winner: 0 });
    expect(s.last!.penalties).toEqual([0, 14, 4]);
    expect(s.round.melds).toHaveLength(melds.length);
  });

  it('only exists in round 13', () => {
    let s = table({ hands: [`${HAND}`, '3H', '4H'], draws: '2D' }, { firstRound: 12 });
    s = does(s, 0, { type: 'draw' });
    const [last] = pick(hand(s, 0), '2D');
    const melds = solveFinish(hand(s, 0).filter((id) => id !== last))!;
    expect(errorOf(() => does(s, 0, { type: 'finish', melds, discard: last }))).toBe(
      'final_round_only',
    );
  });
});

describe('the end of the game', () => {
  function finished(): GameState {
    let s = table(
      { hands: ['7H 7S 7D 9H 9S 9D 4C 5C 6C 7C JH QH KH', '3H', '4H'], draws: '2D' },
      { firstRound: 13 },
    );
    s = does(s, 0, { type: 'draw' });
    const [last] = pick(hand(s, 0), '2D');
    const melds = solveFinish(hand(s, 0).filter((id) => id !== last))!;
    return does(s, 0, { type: 'finish', melds, discard: last });
  }

  it('leaves a state that can still be viewed, and takes no more actions', () => {
    const s = finished();
    expect(s.status).toBe('over');
    expect(nextDue(s)).toBeNull();
    expect(advance(s, T0 + 10 ** 9).state).toBe(s);
    for (let seat = 0; seat < 3; seat++) {
      const view = viewFor(s, seat);
      expect(view.status).toBe('over');
      expect(view.totals).toEqual([0, 3, 4]);
    }
    expect(errorOf(() => does(s, 1, { type: 'draw' }))).toBe('game_over');
    expect(errorOf(() => does(s, 1, { type: 'ready' }))).toBe('game_over');
  });

  it('keeps unplayed rounds out of the score sheet', () => {
    const s = finished();
    expect(s.scores.slice(0, 12).every((row) => row === null)).toBe(true);
    expect(s.scores[12]).toEqual([0, 3, 4]);
  });
});

describe('stealing the discard', () => {
  /** Seat 0 has just discarded the KS; seat 1 is to move. */
  function offered(n = 4): GameState {
    const hands = ['2H KS', '3H 3D', '4H 4D', '5H 5D', '6H 6D', '8H 8D'].slice(0, n);
    let s = table({ hands, draws: '2C 9C 10C JC' });
    s = does(s, 0, { type: 'draw' });
    return discard(s, 0, 'KS');
  }
  const king = (s: GameState) => s.round.steal?.card ?? s.round.discard.at(-1)!;

  it('is offered to everyone but the discarder and the player to move', () => {
    const s = offered();
    expect(s.round.steal).toMatchObject({ from: 0, eligible: [2, 3], settleAt: null });
    expect(errorOf(() => does(s, 0, { type: 'steal', want: true }))).toBe('not_eligible');
    expect(errorOf(() => does(s, 1, { type: 'steal', want: true }))).toBe('not_eligible');
  });

  it('goes to the nearest player clockwise from the player to move, with one penalty card', () => {
    let s = offered();
    const card = king(s);
    s = does(s, 3, { type: 'steal', want: true });
    s = does(s, 2, { type: 'steal', want: true });
    expect(s.round.steal).not.toBeNull();
    // Settled as soon as the player to move draws, because everyone has answered.
    const result = applyAction(s, 1, { type: 'draw' }, T0 + 2_000);
    s = result.state;
    checkInvariants(s);
    expect(s.round.steal).toBeNull();
    expect(hand(s, 2)).toHaveLength(4);
    expect(hand(s, 2)).toContain(card);
    expect(hand(s, 3)).toHaveLength(2);
    expect(s.round.discard.at(-1)).not.toBe(card);
    expect(s.round.turn).toBe(1);

    const steal = result.events.find((e) => e.t === 'steal')!;
    expect(steal).toMatchObject({ seat: 2, card, penalised: true });
    expect(redactEvent(steal, 2)).toMatchObject({ penalty: hand(s, 2)[3] });
    expect(redactEvent(steal, 0)).toMatchObject({ penalty: null });
  });

  it('gives priority by seat order, not by who asked first', () => {
    let s = offered(5);
    s = does(s, 4, { type: 'steal', want: true });
    s = does(s, 2, { type: 'steal', want: false });
    s = does(s, 3, { type: 'steal', want: true });
    s = does(s, 1, { type: 'draw' });
    expect(hand(s, 3)).toHaveLength(4);
    expect(hand(s, 4)).toHaveLength(2);
  });

  it('waits a few seconds after the player to move draws, then settles', () => {
    let s = offered();
    const card = king(s);
    s = does(s, 3, { type: 'steal', want: true });
    s = does(s, 1, { type: 'draw' }, T0 + 5_000);
    expect(s.round.steal?.settleAt).toBe(T0 + 5_000 + CONFIG.stealMs);
    expect(errorOf(() => discard(s, 1, '3H'))).toBe('steal_pending');
    expect(advance(s, T0 + 5_000 + CONFIG.stealMs - 1).state).toBe(s);

    s = advance(s, T0 + 5_000 + CONFIG.stealMs).state;
    checkInvariants(s);
    expect(s.round.steal).toBeNull();
    expect(hand(s, 3)).toContain(card);
    s = discard(s, 1, '3H');
    expect(s.round.turn).toBe(2);
  });

  it('settles on the last answer once the player to move has drawn', () => {
    let s = offered();
    s = does(s, 1, { type: 'draw' });
    s = does(s, 2, { type: 'steal', want: false });
    expect(s.round.steal).not.toBeNull();
    s = does(s, 3, { type: 'steal', want: false });
    expect(s.round.steal).toBeNull();
    expect(hand(s, 2)).toHaveLength(2);
    expect(hand(s, 3)).toHaveLength(2);
  });

  it('is void when the player to move takes the discard', () => {
    let s = offered();
    const card = king(s);
    s = does(s, 2, { type: 'steal', want: true });
    s = does(s, 1, { type: 'take' });
    expect(s.round.steal).toBeNull();
    expect(hand(s, 1)).toContain(card);
    expect(hand(s, 2)).toHaveLength(2);
    expect(errorOf(() => does(s, 2, { type: 'steal', want: true }))).toBe('no_steal_offer');
  });

  it('keeps answers private', () => {
    const s = does(offered(), 2, { type: 'steal', want: true });
    expect(viewFor(s, 2).steal?.mine).toBe('want');
    expect(viewFor(s, 3).steal?.mine).toBeNull();
    expect(JSON.stringify(viewFor(s, 1))).not.toContain('want');
    expect(JSON.stringify(viewFor(s, 3))).not.toContain('want');
  });

  it('does not exist with two players', () => {
    expect(offered(2).round.steal).toBeNull();
    expect(start(2).round.steal).toBeNull();
  });

  it('is offered on the card turned up at the deal', () => {
    expect(start(4).round.steal).toMatchObject({ from: null, eligible: [1, 2, 3] });
  });
});

describe('running out of cards', () => {
  it('reshuffles the discard pile, except its top card, into a new stock', () => {
    let s = table({ hands: ['2H 9S', '3H', '4H'], stockSize: 1 });
    const buried = s.round.discard.length - 1;
    expect(buried).toBeGreaterThan(10);
    s = does(s, 0, { type: 'draw' });
    expect(s.round.stock).toHaveLength(0);
    const result = applyAction(s, 0, { type: 'discard', card: pick(hand(s, 0), '9S')[0] }, T0);
    s = result.state;
    checkInvariants(s);
    expect(result.events.some((e) => e.t === 'reshuffle')).toBe(true);
    expect(s.round.stock).toHaveLength(buried + 1);
    expect(s.round.discard.map((id) => id.slice(0, 2))).toEqual(['9S']);
    expect(s.round.turn).toBe(1);
  });

  it('reshuffles only once: the round ends with no winner when the stock runs out again', () => {
    let s = table({ hands: ['2H 9S', '3H', '4H'], stockSize: 1 });
    s = discard(does(s, 0, { type: 'draw' }), 0, '9S');
    expect(s.round.reshuffles).toBe(1);
    expect(viewFor(s, 0).reshuffles).toBe(1);

    // Run the new stock down to its last card, then play one more turn.
    s.round.discard.unshift(...s.round.stock.splice(1));
    checkInvariants(s);
    s = does(s, 1, { type: 'take' });
    s = discard(s, 1, '9S');
    s = does(passAll(s), 2, { type: 'draw' });
    expect(s.round.stock).toHaveLength(0);
    s = discard(s, 2, '4H');
    expect(s.status).toBe('roundEnd');
    expect(s.last).toMatchObject({ winner: null });
    expect(s.last!.penalties).toEqual(s.last!.points);
  });

  it('ends the round with no winner when there is nothing left to reshuffle', () => {
    let s = table({ hands: ['2H 9S', '3H', '4H'], stockSize: 1 });
    // Move every buried discard into a hand so that only one stock card remains.
    s.round.hands[2].push(...s.round.discard.splice(0));
    checkInvariants(s);
    s = does(s, 0, { type: 'draw' });
    s = discard(s, 0, '9S');
    expect(s.status).toBe('roundEnd');
    expect(s.last).toMatchObject({ winner: null, jokerFinish: false });
    expect(s.last!.penalties[0]).toBeGreaterThan(0);
    expect(s.last!.penalties).toEqual(s.last!.points);
  });
});

describe('timers', () => {
  it('plays the turn for a player who runs out of time', () => {
    const s = table({ hands: ['2H 9S KD', '3H', '4H'], draws: '6C' });
    s.round.turnDeadline = T0 + CONFIG.turnMs;
    expect(nextDue(s)).toBe(T0 + CONFIG.turnMs);
    const result = advance(s, T0 + CONFIG.turnMs);
    const next = result.state;
    checkInvariants(next);
    expect(result.events.map((e) => e.t)).toEqual(['timeout', 'draw', 'discard']);
    expect(next.round.turn).toBe(1);
    expect(next.round.discard.at(-1)!.slice(0, 2)).toBe('6C');
    expect(hand(next, 0)).toHaveLength(3);
    expect(next.players[0].missed).toBe(1);
    expect(next.round.turnDeadline).toBe(T0 + 2 * CONFIG.turnMs);
  });

  it('discards the most expensive card, never a joker, when the drawn card is gone', () => {
    let s = afterOpening('7C X 4D QD');
    s = does(s, 0, { type: 'layoff', meldId: s.round.melds[0].id, cards: pick(hand(s, 0), '7C') });
    s.round.drawn = null;
    const next = advance(s, s.round.turnDeadline!).state;
    expect(next.round.discard.at(-1)!.slice(0, 2)).toBe('QD');
  });

  it('forgets missed turns once the player acts again', () => {
    const s = table({ hands: ['2H 9S KD', '3H', '4H'] });
    s.players[0].missed = 2;
    expect(does(s, 0, { type: 'draw' }).players[0].missed).toBe(0);
  });

  it('restarts the clock instead of playing when nobody was there to see it run out', () => {
    const s = table({ hands: ['2H 9S KD', '3H', '4H'] });
    s.round.turnDeadline = T0 + CONFIG.turnMs;
    const late = T0 + CONFIG.turnMs + CONFIG.stallMs + 1;
    const result = advance(s, late);
    expect(result.events).toEqual([]);
    expect(result.state.round.turn).toBe(0);
    expect(result.state.round.turnDeadline).toBe(late + CONFIG.turnMs);
    expect(hand(result.state, 0)).toHaveLength(3);
  });

  it('has no deadline when the turn timer is off', () => {
    const s = start(2, { config: { ...CONFIG, turnMs: 0 } });
    expect(s.round.turnDeadline).toBeNull();
    expect(nextDue(s)).toBeNull();
  });
});

describe('computer players', () => {
  const mixed = [{ bot: false }, { bot: true }, { bot: true }];

  it('move by themselves after a short pause', () => {
    let s = createGame({ players: mixed, seed: 5, now: T0, config: CONFIG, starter: 1 }).state;
    expect(s.round.botAt).toBe(T0 + CONFIG.botMs);
    expect(s.round.turnDeadline).toBeNull();
    let now = T0;
    for (let i = 0; i < 40 && s.round.turn !== 0; i++) {
      now = nextDue(s)!;
      s = advance(s, now).state;
      checkInvariants(s);
    }
    expect(s.round.turn).toBe(0);
    expect(s.round.turnDeadline).toBe(now + CONFIG.turnMs);
    expect(s.botFaults).toBe(0);
  });

  it('answer a steal offer at once', () => {
    let s = createGame({ players: mixed, seed: 5, now: T0, config: CONFIG }).state;
    s = does(s, 0, { type: 'draw' });
    s = does(s, 0, { type: 'discard', card: hand(s, 0)[0] });
    // Seat 1 is to move; seat 2 is the only player who may steal, and it is a bot.
    expect(s.round.steal?.eligible).toEqual([2]);
    expect(s.round.steal?.answers[2]).toBeDefined();
  });

  it('can take over a seat and hand it back', () => {
    const s = table({ hands: ['2H 9S KD', '3H', '4H'] });
    s.round.turnDeadline = T0 + CONFIG.turnMs;
    const auto = setAuto(s, 0, true, T0 + 500).state;
    expect(auto.players[0].auto).toBe(true);
    expect(auto.round.botAt).toBe(T0 + 500 + CONFIG.botMs);
    expect(auto.round.turnDeadline).toBeNull();
    expect(setAuto(auto, 0, true, T0).state).toBe(auto);

    const back = setAuto(auto, 0, false, T0 + 900).state;
    expect(back.players[0].auto).toBe(false);
    expect(back.round.botAt).toBeNull();
    expect(back.round.turnDeadline).toBe(T0 + 900 + CONFIG.turnMs);
  });

  it('pass on steals while standing in for a person', () => {
    let s = table({ hands: ['2H KS', '3H 3D', '4H 4D', '5H 5D'], draws: '2C 9C' });
    s = setAuto(s, 3, true, T0).state;
    s = does(s, 0, { type: 'draw' });
    s = discard(s, 0, 'KS');
    expect(s.round.steal?.answers).toEqual({ 3: 'pass' });
  });
});

describe('what a player can see', () => {
  it('never includes the stock or another hand', () => {
    let s = start(4);
    s = does(s, 0, { type: 'take' });
    s = does(s, 0, { type: 'discard', card: hand(s, 0)[3] });
    for (let seat = 0; seat < 4; seat++) {
      const json = JSON.stringify(viewFor(s, seat));
      for (const id of hiddenFrom(s, seat)) expect(json).not.toContain(`"${id}"`);
      for (const id of hand(s, seat)) expect(json).toContain(`"${id}"`);
    }
  });

  it('shows the drawn card only to the player who drew it', () => {
    const result = applyAction(start(3), 0, { type: 'draw' }, T0);
    const event = result.events.find((e) => e.t === 'draw')!;
    expect(redactEvent(event, 0)).toMatchObject({ card: result.state.round.drawn });
    expect(redactEvent(event, 1)).toMatchObject({ card: null });
    expect(viewFor(result.state, 0).drawn).toBe(result.state.round.drawn);
    expect(viewFor(result.state, 1).drawn).toBeNull();
  });

  it('reveals every hand once the round is over', () => {
    let s = afterOpening('7C');
    s = does(s, 0, { type: 'layoff', meldId: s.round.melds[0].id, cards: pick(hand(s, 0), '7C') });
    s = discard(s, 0, '2C');
    expect(viewFor(s, 0).last!.hands[1]).toEqual(hand(s, 1));
  });
});
