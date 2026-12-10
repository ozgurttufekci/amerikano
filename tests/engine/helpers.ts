import { expect } from 'vitest';
import {
  buildDeck,
  isJoker,
  isValidSpec,
  runSuit,
  setRank,
  type CardId,
  type GameState,
} from '../../src/engine';

/**
 * Card ids from a compact notation: "7H 10S QD X" (X is a joker). Repeating
 * a face gives the copy from the next deck.
 */
export function ids(text: string): CardId[] {
  const seen = new Map<string, number>();
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const n = seen.get(token) ?? 0;
      seen.set(token, n + 1);
      if (token === 'X') return `X${n}`;
      const rank = token.slice(0, -1) === '10' ? 'T' : token.slice(0, -1);
      return `${rank}${token.slice(-1)}${n}`;
    });
}

const faceOf = (id: CardId): string => (isJoker(id) ? 'X' : id.slice(0, 2));

const toFace = (token: string): string => {
  if (token === 'X') return 'X';
  const rank = token.slice(0, -1) === '10' ? 'T' : token.slice(0, -1);
  return `${rank}${token.slice(-1)}`;
};

export interface Rig {
  /** One entry per seat, in the notation of ids(). */
  hands: string[];
  /** Discard pile, bottom first. Defaults to one arbitrary card. */
  discard?: string;
  /** The next cards to come off the stock, first drawn first. */
  draws?: string;
  /** Cards left in the stock, including `draws`. Defaults to all the rest. */
  stockSize?: number;
}

/**
 * Rearranges the current round so that each player holds exactly the given
 * cards. No card is created or lost: whatever is not named goes to the stock.
 */
export function rig(state: GameState, spec: Rig): GameState {
  const s = structuredClone(state);
  const r = s.round;
  const pool = buildDeck(s.players.length);
  const take = (token: string): CardId => {
    const face = toFace(token);
    const i = pool.findIndex((id) => faceOf(id) === face);
    if (i < 0) throw new Error(`No ${token} left in the deck`);
    return pool.splice(i, 1)[0];
  };
  const list = (text: string | undefined): CardId[] =>
    (text ?? '').trim().split(/\s+/).filter(Boolean).map(take);

  r.hands = spec.hands.map((hand) => list(hand));
  const draws = list(spec.draws);
  r.discard = spec.discard === undefined ? [] : list(spec.discard);
  if (spec.discard === undefined) r.discard = [pool.pop()!];
  r.melds = [];
  r.opened = r.opened.map(() => false);
  r.steal = null;
  r.drawn = null;
  r.openedThisTurn = false;
  r.phase = 'draw';
  const keep = spec.stockSize === undefined ? pool.length : spec.stockSize - draws.length;
  // Cards left out of a short stock are parked at the bottom of the discard pile.
  const spare = pool.splice(0, pool.length - keep);
  r.discard = [...spare, ...r.discard];
  r.stock = [...pool, ...draws.reverse()];
  return s;
}

/** Fails the test unless the state is internally consistent. */
export function checkInvariants(s: GameState): void {
  const r = s.round;
  const n = s.players.length;
  const everything = [
    ...r.stock,
    ...r.discard,
    ...r.hands.flat(),
    ...r.melds.flatMap((meld) => meld.cards),
  ];
  expect(everything.includes(undefined as unknown as CardId)).toBe(false);
  expect([...everything].sort()).toEqual(buildDeck(n).sort());

  for (const meld of r.melds) {
    expect(isValidSpec(meld)).toBe(true);
    if (meld.kind === 'set') expect(setRank(meld.cards)).toBe(meld.rank);
    else expect(runSuit(meld.cards, meld.lo)).toBe(meld.suit);
  }

  expect(r.hands.length).toBe(n);
  expect(r.turn).toBeGreaterThanOrEqual(0);
  expect(r.turn).toBeLessThan(n);
  if (s.status === 'playing') {
    for (const hand of r.hands) expect(hand.length).toBeGreaterThan(0);
    if (r.steal) expect(r.discard[r.discard.length - 1]).toBe(r.steal.card);
    if (r.phase === 'draw') expect(r.stock.length).toBeGreaterThan(0);
  }
  for (const row of s.scores) {
    if (row) for (const value of row) expect(value).toBeGreaterThanOrEqual(0);
  }
}

/** Ids of cards the player must not be able to see. */
export function hiddenFrom(s: GameState, seat: number): CardId[] {
  const r = s.round;
  const hidden = [...r.stock, ...r.discard.slice(0, -1)];
  r.hands.forEach((hand, i) => {
    if (i !== seat) hidden.push(...hand);
  });
  return hidden;
}

/** Picks cards out of a hand by face, e.g. pick(hand, '7H 7S X'). */
export function pick(hand: readonly CardId[], text: string): CardId[] {
  const left = [...hand];
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const face = toFace(token);
      const i = left.findIndex((id) => faceOf(id) === face);
      if (i < 0) throw new Error(`No ${token} in hand ${hand.join(' ')}`);
      return left.splice(i, 1)[0];
    });
}
