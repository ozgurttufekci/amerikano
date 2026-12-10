import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildDeck,
  contractFor,
  contractProgress,
  contractSize,
  isValidSpec,
  largestMeld,
  matchesContract,
  seedRng,
  shuffle,
  solveContract,
  solveFinish,
  type CardId,
  type MeldSpec,
} from '../../src/engine';
import { ids } from './helpers';

/** A selection that satisfies each round's contract. */
const OPENERS: Record<number, string> = {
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

function expectValidCover(cards: readonly CardId[], melds: readonly MeldSpec[]): void {
  for (const meld of melds) expect(isValidSpec(meld)).toBe(true);
  expect(melds.flatMap((meld) => meld.cards).sort()).toEqual([...cards].sort());
}

describe('contracts', () => {
  it('has the thirteen rounds in order', () => {
    const describeRound = (round: number) =>
      contractFor(round)
        .map((req) => `${req.kind}${req.size}`)
        .join('+');
    expect(Array.from({ length: 13 }, (_, i) => describeRound(i + 1))).toEqual([
      'set3',
      'run3',
      'set3+run3',
      'set3+set3',
      'run3+run3',
      'set4',
      'run4',
      'set4+run4',
      'set4+set4',
      'run4+run4',
      'run5',
      'run5+run5',
      '',
    ]);
    expect(contractSize(8)).toBe(8);
    expect(contractSize(13)).toBe(0);
  });

  it('solves a valid opening in every round, in any order the cards are picked', () => {
    const rng = seedRng(7);
    for (let round = 1; round <= 12; round++) {
      const cards = ids(OPENERS[round]);
      for (let i = 0; i < 20; i++) {
        const picked = [...cards];
        shuffle(picked, rng);
        const solutions = solveContract(picked, contractFor(round));
        expect(solutions.length, `round ${round}`).toBeGreaterThan(0);
        for (const melds of solutions) {
          expect(matchesContract(melds, contractFor(round))).toBe(true);
          expectValidCover(cards, melds);
        }
      }
    }
  });

  it('requires exactly the contract: no extra or missing cards', () => {
    expect(solveContract(ids('7H 7S 7D 7C'), contractFor(1))).toEqual([]);
    expect(solveContract(ids('7H 7S'), contractFor(1))).toEqual([]);
    expect(solveContract(ids('4H 5H 6H 7H'), contractFor(2))).toEqual([]);
    expect(solveContract(ids('7H 7S 7D 4C 5C 7C'), contractFor(3))).toEqual([]);
    expect(solveContract(ids('7H 7S 7D'), contractFor(13))).toEqual([]);
  });

  it('accepts jokers in runs and sets', () => {
    expect(solveContract(ids('4H X 6H'), contractFor(2))).toHaveLength(1);
    expect(solveContract(ids('7H 7S X'), contractFor(1))).toHaveLength(1);
    expect(solveContract(ids('7H 7S X 4C X 6C'), contractFor(3)).length).toBeGreaterThan(0);
  });

  it('rejects three jokers', () => {
    expect(solveContract(ids('X X X'), contractFor(1))).toEqual([]);
    expect(solveContract(ids('X X X'), contractFor(2))).toEqual([]);
  });

  it('lists each distinct reading once', () => {
    // The joker can be 4H or 7H.
    const runs = solveContract(ids('5H 6H X'), contractFor(2));
    expect(runs.map((melds) => (melds[0].kind === 'run' ? melds[0].lo : 0)).sort()).toEqual([4, 5]);
    // Two identical sets: the two copies of a card are interchangeable.
    expect(solveContract(ids('7H 7S 7D 7H 7S 7D'), contractFor(4))).toHaveLength(1);
    // Two runs from six consecutive cards split one way only.
    expect(solveContract(ids('4H 5H 6H 7H 8H 9H'), contractFor(5))).toHaveLength(1);
  });

  it('reports partial progress towards a contract', () => {
    const reqs = contractFor(3);
    const none = contractProgress(ids('2H 9S KD'), reqs);
    expect([none.satisfied, none.complete, none.exact]).toEqual([0, false, false]);

    const half = contractProgress(ids('7H 7S 7D 2C'), reqs);
    expect(half.satisfied).toBe(1);
    expect(half.melds[0]?.kind).toBe('set');
    expect(half.melds[1]).toBeNull();

    const full = contractProgress(ids('7H 7S 7D 4C 5C 6C KD'), reqs);
    expect([full.satisfied, full.complete, full.exact]).toEqual([2, true, false]);

    const exact = contractProgress(ids('7H 7S 7D 4C 5C 6C'), reqs);
    expect([exact.complete, exact.exact]).toEqual([true, true]);
  });

  it('keeps jokers out of the opening when real cards will do', () => {
    const progress = contractProgress(ids('7H 7S 7D X 2C'), contractFor(1));
    expect(progress.melds[0]?.cards.sort()).toEqual(ids('7H 7S 7D').sort());
  });

  it('shares a contested card between a set and a run by using a joker', () => {
    const progress = contractProgress(ids('7H 7S 7D 5H 6H X'), contractFor(3));
    expect(progress.complete).toBe(true);
  });
});

describe('finish from hand', () => {
  it('splits thirteen cards into melds', () => {
    const cards = ids('7H 7S 7D 9H 9S 9D 4C 5C 6C 7C JH QH KH');
    const melds = solveFinish(cards);
    expect(melds).not.toBeNull();
    expectValidCover(cards, melds!);
  });

  it('uses jokers where needed', () => {
    const cards = ids('7H 7S X 4C 5C X 7C JH QH KH AH 2D 2S 2C');
    const melds = solveFinish(cards);
    expect(melds).not.toBeNull();
    expectValidCover(cards, melds!);
  });

  it('handles the ace at both ends in the same hand', () => {
    const cards = ids('AH 2H 3H QH KH AH');
    const melds = solveFinish(cards);
    expect(melds).not.toBeNull();
    expectValidCover(cards, melds!);
  });

  it('finds a cover that needs a card to leave its obvious meld', () => {
    // 7H must go to the set; the run takes the joker in its place.
    const cards = ids('5H 6H 7H 7S 7D X');
    const melds = solveFinish(cards);
    expect(melds).not.toBeNull();
    expectValidCover(cards, melds!);
  });

  it('returns null when a card cannot be placed', () => {
    expect(solveFinish(ids('7H 7S 7D 9H 9S 9D 4C 5C 6C 7C JH QH 2D'))).toBeNull();
    expect(solveFinish(ids('7H 7S'))).toBeNull();
    expect(solveFinish(ids('X X X'))).toBeNull();
    expect(solveFinish(ids('7H 7S 7D X X X X'))).not.toBeNull();
  });

  it('always solves a hand built from valid melds', () => {
    const deck = buildDeck(4);
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2 ** 31 - 1 }), (seed) => {
        const rng = seedRng(seed);
        const pool = [...deck];
        shuffle(pool, rng);
        const hand: CardId[] = [];
        // Carve melds out of a shuffled deck until the hand is 9 to 16 cards.
        while (hand.length < 9) {
          const found = largestMeld(pool.slice(0, 30), 1);
          if (!found) break;
          const cards = found.spec.cards.slice(
            0,
            Math.max(3, Math.min(5, found.spec.cards.length)),
          );
          const meld = largestMeld(cards, 1);
          if (!meld) break;
          for (const id of meld.spec.cards) pool.splice(pool.indexOf(id), 1);
          hand.push(...meld.spec.cards);
          shuffle(pool, rng);
        }
        fc.pre(hand.length >= 3);
        shuffle(hand, rng);
        const melds = solveFinish(hand);
        expect(melds).not.toBeNull();
        expectValidCover(hand, melds!);
      }),
      { numRuns: 300 },
    );
  });
});

describe('largest meld', () => {
  it('prefers the longest meld and then the fewest jokers', () => {
    expect(largestMeld(ids('4H 5H 6H 7H 9S 9D'), 0)?.spec).toEqual({
      kind: 'run',
      cards: ids('4H 5H 6H 7H'),
      lo: 4,
    });
    expect(largestMeld(ids('9S 9D X 2C'), 0)).toBeNull();
    expect(largestMeld(ids('9S 9D X 2C'), 1)?.jokers).toBe(1);
    expect(largestMeld(ids('9S 9D 9H X'), 1)?.spec.cards).toHaveLength(4);
  });
});
