/**
 * Solvers: split cards into the melds a contract asks for, find the best
 * progress towards a contract, and partition a whole hand into melds.
 *
 * Cards are pooled by face (rank and suit) so that the copies of a card from
 * different decks, and the jokers, are interchangeable during the search.
 */

import { SUITS, isJoker, parseCard, type CardId } from './cards';
import { MAX_RUN, MAX_SET, MIN_MELD, rankAt, type MeldSpec } from './melds';
import type { Requirement } from './contracts';

const JOKER = -1;

const faceOf = (suit: number, rank: number): number => suit * 16 + rank;
const facePoints = (face: number): number => {
  const rank = face & 15;
  if (rank === 1) return 11;
  return rank >= 10 ? 10 : rank;
};

class Pool {
  /** Card ids by face index (suit * 16 + rank). */
  readonly ids: CardId[][] = Array.from({ length: 64 }, () => []);
  readonly jokerIds: CardId[] = [];
  readonly counts: number[] = new Array<number>(64).fill(0);
  jokers = 0;
  reals = 0;

  constructor(cards: readonly CardId[]) {
    for (const id of cards) {
      if (isJoker(id)) {
        this.jokerIds.push(id);
        this.jokers++;
        continue;
      }
      const card = parseCard(id);
      const face = faceOf(SUITS.indexOf(card.suit!), card.rank);
      this.ids[face].push(id);
      this.counts[face]++;
      this.reals++;
    }
  }

  take(cand: Candidate): void {
    for (const face of cand.faces) {
      if (face === JOKER) this.jokers--;
      else {
        this.counts[face]--;
        this.reals--;
      }
    }
  }

  give(cand: Candidate): void {
    for (const face of cand.faces) {
      if (face === JOKER) this.jokers++;
      else {
        this.counts[face]++;
        this.reals++;
      }
    }
  }
}

interface Candidate {
  kind: 'set' | 'run';
  /** Low position for a run; 0 for a set. */
  lo: number;
  /** Faces in meld order; JOKER for a joker. */
  faces: number[];
  jokers: number;
}

function candidateKey(cand: Candidate): string {
  return `${cand.kind}${cand.lo}:${cand.faces.join(',')}`;
}

function popcount(mask: number): number {
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n;
}

/** Every meld of exactly this kind and size that the pool can make. */
function candidates(pool: Pool, req: Requirement): Candidate[] {
  const out: Candidate[] = [];
  const { size } = req;
  if (req.kind === 'set') {
    if (size < MIN_MELD || size > MAX_SET) return out;
    for (let rank = 1; rank <= 13; rank++) {
      const available: number[] = [];
      for (let suit = 0; suit < 4; suit++) {
        if (pool.counts[faceOf(suit, rank)] > 0) available.push(faceOf(suit, rank));
      }
      for (let mask = 1; mask < 1 << available.length; mask++) {
        const picked = available.filter((_, i) => (mask >> i) & 1);
        const need = size - picked.length;
        if (need < 0 || need > pool.jokers) continue;
        out.push({
          kind: 'set',
          lo: 0,
          faces: [...picked, ...new Array<number>(need).fill(JOKER)],
          jokers: need,
        });
      }
    }
    return out;
  }

  if (size < MIN_MELD || size > MAX_RUN) return out;
  for (let suit = 0; suit < 4; suit++) {
    for (let lo = 1; lo + size - 1 <= 14; lo++) {
      let available = 0;
      for (let i = 0; i < size; i++) {
        if (pool.counts[faceOf(suit, rankAt(lo + i))] > 0) available |= 1 << i;
      }
      for (let mask = available; mask > 0; mask = (mask - 1) & available) {
        const need = size - popcount(mask);
        if (need > pool.jokers) continue;
        const faces: number[] = [];
        for (let i = 0; i < size; i++) {
          faces.push((mask >> i) & 1 ? faceOf(suit, rankAt(lo + i)) : JOKER);
        }
        out.push({ kind: 'run', lo, faces, jokers: need });
      }
    }
  }
  return out;
}

/** Turns chosen candidates back into melds of concrete card ids. */
function materialize(chosen: readonly (Candidate | null)[], pool: Pool): (MeldSpec | null)[] {
  const cursor = new Map<number, number>();
  let joker = 0;
  return chosen.map((cand) => {
    if (!cand) return null;
    const cards = cand.faces.map((face) => {
      if (face === JOKER) return pool.jokerIds[joker++];
      const at = cursor.get(face) ?? 0;
      cursor.set(face, at + 1);
      return pool.ids[face][at];
    });
    return cand.kind === 'set' ? { kind: 'set', cards } : { kind: 'run', cards, lo: cand.lo };
  });
}

/**
 * Every distinct way to split exactly these cards into the contract's melds.
 * The result lists melds in the order of the requirements.
 */
export function solveContract(
  cards: readonly CardId[],
  reqs: readonly Requirement[],
): MeldSpec[][] {
  const total = reqs.reduce((sum, req) => sum + req.size, 0);
  if (reqs.length === 0 || cards.length !== total || new Set(cards).size !== cards.length) {
    return [];
  }
  const pool = new Pool(cards);
  const out: MeldSpec[][] = [];
  const seen = new Set<string>();
  const chosen: Candidate[] = [];

  const search = (i: number): void => {
    if (i === reqs.length) {
      const signature = chosen.map(candidateKey).sort().join('/');
      if (!seen.has(signature)) {
        seen.add(signature);
        out.push(materialize(chosen, pool) as MeldSpec[]);
      }
      return;
    }
    for (const cand of candidates(pool, reqs[i])) {
      pool.take(cand);
      chosen.push(cand);
      search(i + 1);
      chosen.pop();
      pool.give(cand);
    }
  };
  search(0);
  return out;
}

export interface ContractProgress {
  /** One entry per requirement: the meld found for it, or null. */
  melds: (MeldSpec | null)[];
  satisfied: number;
  /** Every requirement is met (other cards may be left over). */
  complete: boolean;
  /** Every requirement is met and no card is left over. */
  exact: boolean;
}

/**
 * The most requirements these cards can meet at once, allowing leftovers.
 * Among equals it prefers fewer jokers, then higher-value cards.
 */
export function contractProgress(
  cards: readonly CardId[],
  reqs: readonly Requirement[],
): ContractProgress {
  const pool = new Pool(cards);
  const chosen: (Candidate | null)[] = [];
  let best: (Candidate | null)[] = reqs.map(() => null);
  let bestScore = [0, 0, 0];

  const better = (a: number[], b: number[]): boolean => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return false;
  };

  const search = (i: number, satisfied: number, jokers: number, points: number): void => {
    if (satisfied + (reqs.length - i) < bestScore[0]) return;
    if (i === reqs.length) {
      const score = [satisfied, -jokers, points];
      if (better(score, bestScore)) {
        bestScore = score;
        best = [...chosen];
      }
      return;
    }
    for (const cand of candidates(pool, reqs[i])) {
      pool.take(cand);
      chosen.push(cand);
      let value = 0;
      for (const face of cand.faces) if (face !== JOKER) value += facePoints(face);
      search(i + 1, satisfied + 1, jokers + cand.jokers, points + value);
      chosen.pop();
      pool.give(cand);
    }
    chosen.push(null);
    search(i + 1, satisfied, jokers, points);
    chosen.pop();
  };
  if (new Set(cards).size === cards.length) search(0, 0, 0, 0);

  const melds = materialize(best, pool);
  const satisfied = melds.filter((meld) => meld !== null).length;
  const complete = reqs.length > 0 && satisfied === reqs.length;
  const used = melds.reduce((sum, meld) => sum + (meld ? meld.cards.length : 0), 0);
  return { melds, satisfied, complete, exact: complete && used === cards.length };
}

/**
 * Splits all of these cards into valid melds, or returns null when that is
 * impossible. Used for the finish-from-hand round.
 */
export function solveFinish(cards: readonly CardId[]): MeldSpec[] | null {
  if (cards.length < MIN_MELD || new Set(cards).size !== cards.length) return null;
  const pool = new Pool(cards);
  if (pool.reals === 0) return null;
  const failed = new Set<string>();
  const chosen: Candidate[] = [];

  const search = (): boolean => {
    if (pool.reals === 0) return pool.jokers === 0;
    const key = `${pool.counts.join('')}|${pool.jokers}`;
    if (failed.has(key)) return false;

    // The lowest remaining face must belong to some meld; try them all.
    let first = 0;
    while (pool.counts[first] === 0) first++;
    const suit = first >> 4;
    const rank = first & 15;
    pool.counts[first]--;
    pool.reals--;

    const found = trySets(first, rank) || tryRuns(first, suit, rank);

    if (!found) {
      pool.counts[first]++;
      pool.reals++;
      failed.add(key);
    }
    return found;
  };

  const trySets = (first: number, rank: number): boolean => {
    const others: number[] = [];
    for (let suit = 0; suit < 4; suit++) {
      const face = faceOf(suit, rank);
      if (face !== first && pool.counts[face] > 0) others.push(face);
    }
    for (let mask = 0; mask < 1 << others.length; mask++) {
      const picked = others.filter((_, i) => (mask >> i) & 1);
      for (let size = MIN_MELD; size <= MAX_SET; size++) {
        const need = size - 1 - picked.length;
        if (need < 0 || need > pool.jokers) continue;
        const cand: Candidate = {
          kind: 'set',
          lo: 0,
          faces: [first, ...picked, ...new Array<number>(need).fill(JOKER)].sort(
            (a, b) => (a === JOKER ? 99 : a) - (b === JOKER ? 99 : b),
          ),
          jokers: need,
        };
        for (const face of picked) {
          pool.counts[face]--;
          pool.reals--;
        }
        pool.jokers -= need;
        chosen.push(cand);
        if (search()) return true;
        chosen.pop();
        pool.jokers += need;
        for (const face of picked) {
          pool.counts[face]++;
          pool.reals++;
        }
      }
    }
    return false;
  };

  const tryRuns = (first: number, suit: number, rank: number): boolean => {
    for (const position of rank === 1 ? [1, 14] : [rank]) {
      // cells[p] is the face placed at position p (JOKER for a joker).
      const cells = new Map<number, number>([[position, first]]);

      const finish = (lo: number, hi: number): boolean => {
        const faces: number[] = [];
        let jokers = 0;
        for (let p = lo; p <= hi; p++) {
          const face = cells.get(p)!;
          if (face === JOKER) jokers++;
          faces.push(face);
        }
        chosen.push({ kind: 'run', lo, faces, jokers });
        if (search()) return true;
        chosen.pop();
        return false;
      };

      const place = (p: number, next: () => boolean): boolean => {
        const face = faceOf(suit, rankAt(p));
        if (pool.counts[face] > 0) {
          pool.counts[face]--;
          pool.reals--;
          cells.set(p, face);
          if (next()) return true;
          pool.counts[face]++;
          pool.reals++;
        }
        if (pool.jokers > 0) {
          pool.jokers--;
          cells.set(p, JOKER);
          if (next()) return true;
          pool.jokers++;
        }
        cells.delete(p);
        return false;
      };

      const growUp = (lo: number, hi: number): boolean => {
        const length = hi - lo + 1;
        if (length >= MIN_MELD && finish(lo, hi)) return true;
        const p = hi + 1;
        if (p > 14 || length >= MAX_RUN) return false;
        return place(p, () => growUp(lo, p));
      };

      const growDown = (lo: number): boolean => {
        if (growUp(lo, position)) return true;
        const p = lo - 1;
        if (p < 1 || position - p + 1 > MAX_RUN) return false;
        return place(p, () => growDown(p));
      };

      if (growDown(position)) return true;
    }
    return false;
  };

  if (!search()) return null;
  return materialize(chosen, pool) as MeldSpec[];
}

export interface FoundMeld {
  spec: MeldSpec;
  jokers: number;
}

/**
 * The largest meld of at most `maxSize` cards that these cards can make using
 * at most `maxJokers` jokers, preferring fewer jokers among melds of equal
 * size. Null if there is none.
 */
export function largestMeld(
  cards: readonly CardId[],
  maxJokers: number,
  maxSize: number = MAX_RUN,
): FoundMeld | null {
  const pool = new Pool(cards);
  const top = Math.min(MAX_RUN, cards.length, maxSize);
  for (let size = top; size >= MIN_MELD; size--) {
    let best: Candidate | null = null;
    for (const kind of ['run', 'set'] as const) {
      for (const cand of candidates(pool, { kind, size })) {
        if (cand.jokers > maxJokers) continue;
        if (!best || cand.jokers < best.jokers) best = cand;
      }
    }
    if (best) return { spec: materialize([best], pool)[0]!, jokers: best.jokers };
  }
  return null;
}
