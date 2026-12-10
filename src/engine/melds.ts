/**
 * Melds: sets and runs, with jokers.
 *
 * A set is 3 or 4 cards of one rank in different suits.
 * A run is 3 to 13 consecutive cards of one suit. Positions run from 1 (ace
 * low) to 14 (ace high); a run cannot contain both, so it cannot wrap around.
 * Jokers are wild in both, but a meld needs at least one real card.
 *
 * In a run every joker has a fixed position, so it stands for one specific
 * card. In a set a joker stands for any suit the set is missing.
 */

import { SUITS, isJoker, parseCard, type CardId, type Suit } from './cards';

export const MIN_MELD = 3;
export const MAX_SET = 4;
export const MAX_RUN = 13;

export interface SetSpec {
  kind: 'set';
  cards: CardId[];
}

export interface RunSpec {
  kind: 'run';
  /** In position order: cards[i] sits at position lo + i. */
  cards: CardId[];
  lo: number;
}

export type MeldSpec = SetSpec | RunSpec;

export interface TableSet extends SetSpec {
  id: string;
  owner: number;
  rank: number;
}

export interface TableRun extends RunSpec {
  id: string;
  owner: number;
  suit: Suit;
}

export type TableMeld = TableSet | TableRun;

/** The rank that sits at a run position (position 14 is the ace). */
export function rankAt(position: number): number {
  return position === 14 ? 1 : position;
}

function hasDuplicates(cards: readonly CardId[]): boolean {
  return new Set(cards).size !== cards.length;
}

/** Returns the rank of a valid set, or null. */
export function setRank(cards: readonly CardId[]): number | null {
  if (cards.length < MIN_MELD || cards.length > MAX_SET || hasDuplicates(cards)) return null;
  let rank = 0;
  const suits = new Set<Suit>();
  for (const id of cards) {
    const card = parseCard(id);
    if (card.joker) continue;
    if (rank === 0) rank = card.rank;
    else if (card.rank !== rank) return null;
    if (suits.has(card.suit!)) return null;
    suits.add(card.suit!);
  }
  return rank === 0 ? null : rank;
}

/** Returns the suit of a valid run whose cards are given in position order, or null. */
export function runSuit(cards: readonly CardId[], lo: number): Suit | null {
  const n = cards.length;
  if (!Number.isInteger(lo) || n < MIN_MELD || n > MAX_RUN || hasDuplicates(cards)) return null;
  if (lo < 1 || lo + n - 1 > 14) return null;
  let suit: Suit | null = null;
  for (let i = 0; i < n; i++) {
    const card = parseCard(cards[i]);
    if (card.joker) continue;
    if (suit === null) suit = card.suit;
    else if (card.suit !== suit) return null;
    if (card.rank !== rankAt(lo + i)) return null;
  }
  return suit;
}

export function isValidSpec(spec: MeldSpec): boolean {
  return spec.kind === 'set' ? setRank(spec.cards) !== null : runSuit(spec.cards, spec.lo) !== null;
}

/** Real cards in suit order, then jokers. */
export function orderSet(cards: readonly CardId[]): CardId[] {
  const reals = cards.filter((id) => !isJoker(id));
  const jokers = cards.filter((id) => isJoker(id));
  reals.sort((a, b) => SUITS.indexOf(parseCard(a).suit!) - SUITS.indexOf(parseCard(b).suit!));
  return [...reals, ...jokers];
}

/**
 * Every way a group of cards can be read as one meld. Without jokers there
 * is at most one reading. With jokers there can be several: a joker at
 * either end of a run, or a lone real card that could start a set or a run.
 */
export function readings(cards: readonly CardId[]): MeldSpec[] {
  const out: MeldSpec[] = [];
  if (hasDuplicates(cards)) return out;
  if (setRank(cards) !== null) out.push({ kind: 'set', cards: orderSet(cards) });

  const n = cards.length;
  const reals = cards.filter((id) => !isJoker(id)).map(parseCard);
  const jokers = cards.filter((id) => isJoker(id));
  if (n < MIN_MELD || n > MAX_RUN || reals.length === 0) return out;
  if (reals.some((card) => card.suit !== reals[0].suit)) return out;
  if (new Set(reals.map((card) => card.rank)).size !== reals.length) return out;

  const hasAce = reals.some((card) => card.rank === 1);
  for (const acePosition of hasAce ? [1, 14] : [1]) {
    const byPosition = new Map<number, CardId>();
    for (const card of reals) byPosition.set(card.rank === 1 ? acePosition : card.rank, card.id);
    const positions = [...byPosition.keys()];
    const min = Math.min(...positions);
    const max = Math.max(...positions);
    if (max - min + 1 > n) continue;
    const from = Math.max(1, max - n + 1);
    const to = Math.min(min, 14 - n + 1);
    for (let lo = from; lo <= to; lo++) {
      const spare = [...jokers];
      const ordered: CardId[] = [];
      for (let p = lo; p < lo + n; p++) ordered.push(byPosition.get(p) ?? spare.shift()!);
      out.push({ kind: 'run', cards: ordered, lo });
    }
  }
  return out;
}

/**
 * The melds that result from adding cards to a meld on the table. Usually
 * one; several when added jokers could go at either end of a run.
 */
export function layOffOptions(meld: TableMeld, added: readonly CardId[]): MeldSpec[] {
  if (added.length === 0) return [];
  if (hasDuplicates([...meld.cards, ...added])) return [];

  if (meld.kind === 'set') {
    const all = [...meld.cards, ...added];
    return setRank(all) === meld.rank ? [{ kind: 'set', cards: orderSet(all) }] : [];
  }

  const out: MeldSpec[] = [];
  const n = meld.cards.length;
  const k = added.length;
  if (n + k > MAX_RUN) return out;
  const hi = meld.lo + n - 1;
  const reals = added.filter((id) => !isJoker(id)).map(parseCard);
  const jokers = added.filter((id) => isJoker(id));
  if (reals.some((card) => card.suit !== meld.suit)) return out;

  for (let below = 0; below <= k; below++) {
    const lo = meld.lo - below;
    const top = hi + (k - below);
    if (lo < 1 || top > 14) continue;
    const spare = [...jokers];
    const pending = [...reals];
    const fill = (position: number): CardId | null => {
      const i = pending.findIndex((card) => card.rank === rankAt(position));
      if (i >= 0) return pending.splice(i, 1)[0].id;
      return spare.shift() ?? null;
    };
    const low: (CardId | null)[] = [];
    const high: (CardId | null)[] = [];
    for (let p = lo; p < meld.lo; p++) low.push(fill(p));
    for (let p = hi + 1; p <= top; p++) high.push(fill(p));
    if (pending.length > 0 || low.includes(null) || high.includes(null)) continue;
    out.push({
      kind: 'run',
      cards: [...(low as CardId[]), ...meld.cards, ...(high as CardId[])],
      lo,
    });
  }
  return out;
}

/** Index of the joker in a table meld that a real card can replace, or -1. */
export function swapIndex(meld: TableMeld, cardId: CardId): number {
  const card = parseCard(cardId);
  if (card.joker || meld.cards.includes(cardId)) return -1;
  if (meld.kind === 'set') {
    if (card.rank !== meld.rank) return -1;
    if (meld.cards.some((id) => !isJoker(id) && parseCard(id).suit === card.suit)) return -1;
    return meld.cards.findIndex((id) => isJoker(id));
  }
  if (card.suit !== meld.suit) return -1;
  return meld.cards.findIndex((id, i) => isJoker(id) && rankAt(meld.lo + i) === card.rank);
}

/** What a joker in a table meld stands for: a rank and, in a run, a suit. */
export function jokerStandsFor(
  meld: TableMeld,
  index: number,
): { rank: number; suit: Suit | null } | null {
  if (!isJoker(meld.cards[index] ?? '')) return null;
  if (meld.kind === 'set') return { rank: meld.rank, suit: null };
  return { rank: rankAt(meld.lo + index), suit: meld.suit };
}

/** Suits a set does not have yet. */
export function missingSuits(meld: TableSet): Suit[] {
  const present = new Set(meld.cards.filter((id) => !isJoker(id)).map((id) => parseCard(id).suit));
  return SUITS.filter((suit) => !present.has(suit));
}
