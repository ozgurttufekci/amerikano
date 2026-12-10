import { describe, expect, it } from 'vitest';
import {
  buildDeck,
  cardPoints,
  handPoints,
  layOffOptions,
  parseCard,
  readings,
  runSuit,
  setRank,
  swapIndex,
  type TableMeld,
} from '../../src/engine';
import { ids } from './helpers';

const tableSet = (text: string): TableMeld => {
  const cards = ids(text);
  return { id: 'm1', owner: 0, kind: 'set', rank: setRank(cards)!, cards };
};
const tableRun = (text: string, lo: number): TableMeld => {
  const cards = ids(text);
  return { id: 'm1', owner: 0, kind: 'run', suit: runSuit(cards, lo)!, lo, cards };
};

describe('cards', () => {
  it('builds two decks and four jokers for up to four players', () => {
    for (const players of [2, 3, 4]) {
      const deck = buildDeck(players);
      expect(deck).toHaveLength(108);
      expect(new Set(deck).size).toBe(108);
      expect(deck.filter((id) => parseCard(id).joker)).toHaveLength(4);
    }
  });

  it('builds three decks and six jokers for five or six players', () => {
    for (const players of [5, 6]) {
      const deck = buildDeck(players);
      expect(deck).toHaveLength(162);
      expect(new Set(deck).size).toBe(162);
      expect(deck.filter((id) => parseCard(id).joker)).toHaveLength(6);
    }
  });

  it('scores joker 25, ace 11, ten and court cards 10, others face value', () => {
    expect(ids('X AH KS 10D 7C').map(cardPoints)).toEqual([25, 11, 10, 10, 7]);
    expect(handPoints(ids('X AH KS 10D 7C'))).toBe(63);
    expect(handPoints(ids('2H JD QC'))).toBe(22);
  });

  it('rejects malformed card ids', () => {
    expect(() => parseCard('ZZ9')).toThrow();
    expect(() => parseCard('')).toThrow();
  });
});

describe('sets', () => {
  it('accepts three or four cards of one rank in different suits', () => {
    expect(setRank(ids('7H 7S 7D'))).toBe(7);
    expect(setRank(ids('KH KS KD KC'))).toBe(13);
  });

  it('accepts jokers standing in for missing suits', () => {
    expect(setRank(ids('7H 7S X'))).toBe(7);
    expect(setRank(ids('7H X X'))).toBe(7);
    expect(setRank(ids('7H 7S 7D X'))).toBe(7);
  });

  it('rejects a repeated suit, mixed ranks, wrong sizes and all jokers', () => {
    expect(setRank(ids('7H 7H 7S'))).toBeNull();
    expect(setRank(ids('7H 8S 7D'))).toBeNull();
    expect(setRank(ids('7H 7S'))).toBeNull();
    expect(setRank(ids('7H 7S 7D 7C X'))).toBeNull();
    expect(setRank(ids('X X X'))).toBeNull();
  });
});

describe('runs', () => {
  it('accepts consecutive cards of one suit', () => {
    expect(runSuit(ids('4H 5H 6H'), 4)).toBe('H');
    expect(runSuit(ids('9S 10S JS QS KS'), 9)).toBe('S');
  });

  it('lets the ace be low or high but not wrap around', () => {
    expect(runSuit(ids('AH 2H 3H'), 1)).toBe('H');
    expect(runSuit(ids('QH KH AH'), 12)).toBe('H');
    expect(runSuit(ids('KH AH 2H'), 13)).toBeNull();
    expect(readings(ids('KH AH 2H'))).toEqual([]);
  });

  it('accepts jokers anywhere in a run', () => {
    expect(runSuit(ids('4H X 6H'), 4)).toBe('H');
    expect(runSuit(ids('X 5H 6H'), 4)).toBe('H');
    expect(runSuit(ids('4H 5H X X'), 4)).toBe('H');
  });

  it('rejects mixed suits, gaps, wrong positions and all jokers', () => {
    expect(runSuit(ids('4H 5S 6H'), 4)).toBeNull();
    expect(runSuit(ids('4H 5H 7H'), 4)).toBeNull();
    expect(runSuit(ids('4H 5H 6H'), 5)).toBeNull();
    expect(runSuit(ids('X X X'), 4)).toBeNull();
    expect(runSuit(ids('4H 5H'), 4)).toBeNull();
  });

  it('allows at most thirteen cards', () => {
    const all = ids('AH 2H 3H 4H 5H 6H 7H 8H 9H 10H JH QH KH');
    expect(runSuit(all, 1)).toBe('H');
    expect(runSuit([...all, ...ids('AH AH').slice(1)], 1)).toBeNull();
  });
});

describe('readings', () => {
  it('finds the single reading of a meld without jokers', () => {
    expect(readings(ids('7D 7H 7S'))).toEqual([{ kind: 'set', cards: ids('7H 7S 7D') }]);
    expect(readings(ids('6H 4H 5H'))).toEqual([{ kind: 'run', cards: ids('4H 5H 6H'), lo: 4 }]);
  });

  it('places a joker in a gap', () => {
    expect(readings(ids('6H X 4H'))).toEqual([{ kind: 'run', cards: ids('4H X 6H'), lo: 4 }]);
  });

  it('offers both ends for a joker next to a run', () => {
    expect(readings(ids('5H 6H X'))).toEqual([
      { kind: 'run', cards: ids('X 5H 6H'), lo: 4 },
      { kind: 'run', cards: ids('5H 6H X'), lo: 5 },
    ]);
  });

  it('does not run past the ace', () => {
    expect(readings(ids('KH AH X'))).toEqual([{ kind: 'run', cards: ids('X KH AH'), lo: 12 }]);
    expect(readings(ids('AH 2H X'))).toEqual([{ kind: 'run', cards: ids('AH 2H X'), lo: 1 }]);
  });

  it('reads one real card with two jokers as a set or as runs', () => {
    const found = readings(ids('5H X X'));
    expect(found.filter((r) => r.kind === 'set')).toHaveLength(1);
    expect(found.filter((r) => r.kind === 'run').map((r) => (r.kind === 'run' ? r.lo : 0))).toEqual(
      [3, 4, 5],
    );
  });

  it('finds nothing for three jokers, two cards or junk', () => {
    expect(readings(ids('X X X'))).toEqual([]);
    expect(readings(ids('7H 7S'))).toEqual([]);
    expect(readings(ids('7H 9S KD'))).toEqual([]);
  });

  it('never returns an invalid meld', () => {
    for (const text of ['5H 6H X', '5H X X', 'AH X X', 'QH KH X X', '7H 7S X', '2C X 4C X']) {
      for (const reading of readings(ids(text))) {
        if (reading.kind === 'set') expect(setRank(reading.cards)).not.toBeNull();
        else expect(runSuit(reading.cards, reading.lo)).not.toBeNull();
      }
    }
  });
});

describe('laying off', () => {
  it('extends a run at either end', () => {
    const meld = tableRun('5H 6H 7H', 5);
    expect(layOffOptions(meld, ids('8H'))).toEqual([
      { kind: 'run', cards: ids('5H 6H 7H 8H'), lo: 5 },
    ]);
    expect(layOffOptions(meld, ids('4H'))).toEqual([
      { kind: 'run', cards: ids('4H 5H 6H 7H'), lo: 4 },
    ]);
    expect(layOffOptions(meld, ids('4H 8H 9H'))).toEqual([
      { kind: 'run', cards: ids('4H 5H 6H 7H 8H 9H'), lo: 4 },
    ]);
  });

  it('offers both ends for a joker', () => {
    const options = layOffOptions(tableRun('5H 6H 7H', 5), ids('X'));
    expect(options.map((o) => (o.kind === 'run' ? o.lo : 0))).toEqual([5, 4]);
  });

  it('uses a joker to bridge to a card further along', () => {
    expect(layOffOptions(tableRun('5H 6H 7H', 5), ids('X 9H'))).toEqual([
      { kind: 'run', cards: ids('5H 6H 7H X 9H'), lo: 5 },
    ]);
  });

  it('rejects cards that do not fit a run', () => {
    const meld = tableRun('5H 6H 7H', 5);
    expect(layOffOptions(meld, ids('9H'))).toEqual([]);
    expect(layOffOptions(meld, ids('8S'))).toEqual([]);
    expect(layOffOptions(meld, ids('6H 6H').slice(1))).toEqual([]);
    expect(layOffOptions(tableRun('QH KH AH', 12), ids('2H'))).toEqual([]);
  });

  it('adds the fourth suit to a set, and nothing beyond four cards', () => {
    expect(layOffOptions(tableSet('7H 7S 7D'), ids('7C'))).toEqual([
      { kind: 'set', cards: ids('7H 7S 7D 7C') },
    ]);
    expect(layOffOptions(tableSet('7H 7S 7D'), ids('7H 7H').slice(1))).toEqual([]);
    expect(layOffOptions(tableSet('7H 7S 7D'), ids('8C'))).toEqual([]);
    expect(layOffOptions(tableSet('7H 7S 7D 7C'), ids('X'))).toEqual([]);
    expect(layOffOptions(tableSet('7H 7S X'), ids('7D'))).toHaveLength(1);
    expect(layOffOptions(tableSet('7H 7S 7D X'), ids('7C'))).toEqual([]);
  });
});

describe('swapping a joker', () => {
  it('replaces the joker in a run with the card it stands for', () => {
    const meld = tableRun('5H X 7H', 5);
    expect(swapIndex(meld, ids('6H')[0])).toBe(1);
    expect(swapIndex(meld, ids('8H')[0])).toBe(-1);
    expect(swapIndex(meld, ids('6S')[0])).toBe(-1);
  });

  it('handles the ace at either end of a run', () => {
    expect(swapIndex(tableRun('X 2H 3H', 1), ids('AH')[0])).toBe(0);
    expect(swapIndex(tableRun('QH KH X', 12), ids('AH')[0])).toBe(2);
  });

  it('replaces a joker in a set with any missing suit', () => {
    const meld = tableSet('7H 7S X');
    expect(swapIndex(meld, ids('7D')[0])).toBe(2);
    expect(swapIndex(meld, ids('7C')[0])).toBe(2);
    expect(swapIndex(meld, ids('7H 7H')[1])).toBe(-1);
    expect(swapIndex(meld, ids('8D')[0])).toBe(-1);
  });

  it('never swaps a joker for a joker, or into a meld without one', () => {
    expect(swapIndex(tableSet('7H 7S X'), 'X5')).toBe(-1);
    expect(swapIndex(tableSet('7H 7S 7D'), ids('7C')[0])).toBe(-1);
  });
});
