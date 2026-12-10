import { describe, expect, it } from 'vitest';
import {
  createGame,
  viewFor,
  type CardId,
  type GameState,
  type PlayerView,
  type TableMeld,
} from '../../src/engine';
import {
  arrange,
  handLayout,
  intoRows,
  keepOrder,
  sortHand,
} from '../../src/client/game/handOrder';
import { cellOf, finishDiscards, movesFor, openingHint } from '../../src/client/game/moves';

/** A view for seat 0 with the given hand, at the given point of the game. */
function view(
  hand: CardId[],
  options: {
    round?: number;
    phase?: 'draw' | 'play';
    turn?: number;
    opened?: boolean;
    openedThisTurn?: boolean;
    melds?: TableMeld[];
    steal?: boolean;
    players?: number;
  } = {},
): PlayerView {
  const players = options.players ?? 3;
  const state: GameState = createGame({
    players: Array.from({ length: players }, () => ({ bot: false })),
    seed: [1, 2, 3, 4],
    now: 0,
    firstRound: options.round ?? 1,
  }).state;
  const r = state.round;
  r.hands[0] = hand;
  r.turn = options.turn ?? 0;
  r.phase = options.phase ?? 'play';
  r.opened[0] = options.opened ?? false;
  r.openedThisTurn = options.openedThisTurn ?? false;
  r.melds = options.melds ?? [];
  r.steal = options.steal
    ? { card: r.discard[r.discard.length - 1], from: 2, eligible: [1], answers: {}, settleAt: 1000 }
    : null;
  return viewFor(state, 0);
}

const run = (cards: CardId[], lo: number, suit: 'H' | 'S' | 'D' | 'C'): TableMeld => ({
  id: 'm1',
  owner: 1,
  kind: 'run',
  cards,
  lo,
  suit,
});
const set = (cards: CardId[], rank: number): TableMeld => ({
  id: 'm2',
  owner: 1,
  kind: 'set',
  cards,
  rank,
});

describe('movesFor', () => {
  it('offers drawing and taking only in the draw phase of your own turn', () => {
    const mine = movesFor(view(['7H0', '8H0'], { phase: 'draw' }), []);
    expect(mine.canDraw).toBe(true);
    expect(mine.canTake).toBe(true);
    expect(mine.playing).toBe(false);

    const theirs = movesFor(view(['7H0', '8H0'], { phase: 'draw', turn: 1 }), []);
    expect(theirs.myTurn).toBe(false);
    expect(theirs.canDraw).toBe(false);
    expect(theirs.canTake).toBe(false);
  });

  it('finds an opening only when the selection is exactly the contract', () => {
    const hand = ['7H0', '7S0', '7D0', '9C0', 'KD0'];
    const v = view(hand, { round: 1 });
    expect(movesFor(v, ['7H0', '7S0', '7D0']).openings).toHaveLength(1);
    expect(movesFor(v, ['7H0', '7S0']).openings).toHaveLength(0);
    expect(movesFor(v, ['7H0', '7S0', '7D0', '9C0']).openings).toHaveLength(0);
    // New melds and lay-offs are not on offer before opening.
    expect(movesFor(v, ['7H0', '7S0', '7D0']).melds).toHaveLength(0);
  });

  it('does not let the opening use the last card', () => {
    const v = view(['7H0', '7S0', '7D0'], { round: 1 });
    expect(movesFor(v, ['7H0', '7S0', '7D0']).openings).toHaveLength(0);
  });

  it('offers a choice when jokers make the opening ambiguous', () => {
    // Round 3: a set of 3 and a run of 3. The joker can complete either one.
    const hand = ['7H0', '7S0', '7D0', '8D0', 'X0', '9D0', 'KC0'];
    const openings = movesFor(view(hand, { round: 3 }), [
      '7H0',
      '7S0',
      '7D0',
      '8D0',
      'X0',
      '9D0',
    ]).openings;
    expect(openings.length).toBeGreaterThan(1);
    for (const melds of openings) expect(melds.map((m) => m.kind).sort()).toEqual(['run', 'set']);
  });

  it('allows only a discard in the turn the player opened', () => {
    const v = view(['4C0', '5C0', '6C0', 'KD0'], { opened: true, openedThisTurn: true });
    const moves = movesFor(v, ['4C0', '5C0', '6C0']);
    expect(moves.mayMeld).toBe(false);
    expect(moves.melds).toHaveLength(0);
    expect(movesFor(v, ['KD0']).discard).toBe('KD0');
  });

  it('offers new melds, lay-offs and swaps once opened', () => {
    const table = [run(['5H0', 'X1', '7H0'], 5, 'H'), set(['9H0', '9S0', '9D0'], 9)];
    const v = view(['4C0', '5C0', '6C0', '6H0', '8H0', '9C0', 'KD0'], {
      opened: true,
      melds: table,
    });

    expect(movesFor(v, ['4C0', '5C0', '6C0']).melds).toHaveLength(1);
    expect(movesFor(v, ['4C0', '5C0']).melds).toHaveLength(0);

    const eight = movesFor(v, ['8H0']).targets;
    expect(eight.get('m1')?.layoffs).toHaveLength(1);
    expect(eight.get('m1')?.swap).toBe(-1);
    expect(eight.has('m2')).toBe(false);

    // The six replaces the joker; it cannot also be added, because the six is already there.
    const six = movesFor(v, ['6H0']).targets;
    expect(six.get('m1')?.swap).toBe(1);
    expect(six.get('m1')?.layoffs).toHaveLength(0);

    expect(movesFor(v, ['9C0']).targets.get('m2')?.layoffs).toHaveLength(1);
  });

  it('offers both adding and swapping when a card fits a set with a joker either way', () => {
    const table = [set(['9H0', '9S0', 'X0'], 9)];
    const target = movesFor(view(['9D0', 'KD0'], { opened: true, melds: table }), [
      '9D0',
    ]).targets.get('m2');
    expect(target?.layoffs).toHaveLength(1);
    expect(target?.swap).toBe(2);
  });

  it('offers both ends when a joker is added to a run', () => {
    const table = [run(['5H0', '6H0', '7H0'], 5, 'H')];
    const target = movesFor(view(['X0', 'KD0'], { opened: true, melds: table }), [
      'X0',
    ]).targets.get('m1');
    expect(target?.layoffs.map((m) => (m.kind === 'run' ? m.lo : 0)).sort()).toEqual([4, 5]);
  });

  it('never lets the last card be melded or laid off', () => {
    const table = [run(['5H0', '6H0', '7H0'], 5, 'H')];
    const v = view(['8H0'], { opened: true, melds: table });
    const moves = movesFor(v, ['8H0']);
    expect(moves.targets.size).toBe(0);
    expect(moves.discard).toBe('8H0');
  });

  it('blocks the discard while the others may still claim the previous one', () => {
    const moves = movesFor(view(['8H0', 'KD0'], { steal: true }), ['KD0']);
    expect(moves.stealPending).toBe(true);
    expect(moves.discard).toBeNull();
  });

  it('finds the finish in the last round, and nothing else', () => {
    const hand = ['4C0', '5C0', '6C0', '9H0', '9S0', '9D0', 'KD0'];
    const v = view(hand, { round: 13 });
    const moves = movesFor(v, ['KD0']);
    expect(moves.mayFinish).toBe(true);
    expect(moves.mayOpen).toBe(false);
    expect(moves.finish).toHaveLength(2);
    expect(moves.discard).toBe('KD0');
    expect(movesFor(v, ['4C0']).finish).toBeNull();
    expect(movesFor(v, ['4C0', '5C0', '6C0']).openings).toHaveLength(0);
  });
});

describe('openingHint', () => {
  it('reports which parts of the contract the hand can make', () => {
    const hint = openingHint(['7H0', '7S0', '7D0', '8D0', '2C0', 'KC0'], 3, false);
    expect(hint?.satisfied).toBe(1);
    expect(hint?.complete).toBe(false);
    expect(hint?.melds[0]?.kind).toBe('set');
    expect(hint?.melds[1]).toBeNull();
  });

  it('is absent once opened and in the last round', () => {
    expect(openingHint(['7H0'], 1, true)).toBeNull();
    expect(openingHint(['7H0'], 13, false)).toBeNull();
  });
});

describe('finishDiscards', () => {
  it('lists the cards whose discard leaves a hand of sets and runs', () => {
    // Two melds and one loose card: only the loose card can go.
    expect(finishDiscards(['4C0', '5C0', '6C0', '9H0', '9S0', '9D0', 'KD0'])).toEqual(['KD0']);
    // A run of four: either end can go, the middle cannot.
    expect(finishDiscards(['4C0', '5C0', '6C0', '7C0', '9H0', '9S0', '9D0']).sort()).toEqual([
      '4C0',
      '7C0',
    ]);
    expect(finishDiscards(['4C0', '5C0', '8C0', '9H0', '9S0', '9D0', 'KD0'])).toEqual([]);
  });

  it('lists copies of a card once', () => {
    // One of the two kings of diamonds has to go; the joker is needed.
    const hand = ['4C0', '5C0', '6C0', 'KH0', 'KS0', 'KD0', 'KD1', 'X0'];
    expect(finishDiscards(hand)).toEqual(['KD0']);
  });

  it('puts a joker first', () => {
    // Everything fits with a card to spare, so any card can go, the joker included.
    const hand = ['4C0', '5C0', '6C0', 'KH0', 'KS0', 'KD0', 'KC0', 'X0'];
    const options = finishDiscards(hand);
    expect(options[0]).toBe('X0');
    expect([...options].sort()).toEqual([...hand].sort());
  });
});

describe('cellOf', () => {
  it('says what a joker stands for', () => {
    expect(cellOf({ kind: 'run', cards: ['5H0', 'X0', '7H0'], lo: 5 }, 1)).toEqual({
      rank: 6,
      suit: 'H',
    });
    expect(cellOf({ kind: 'run', cards: ['QS0', 'KS0', 'X0'], lo: 12 }, 2)).toEqual({
      rank: 1,
      suit: 'S',
    });
    expect(cellOf({ kind: 'set', cards: ['9H0', '9S0', 'X0'] }, 2)).toEqual({
      rank: 9,
      suit: null,
    });
  });
});

describe('hand order', () => {
  const hand = ['KD0', '3H0', 'X0', '3S0', 'AH0', '3H1', '9C0'];

  it('sorts by suit then rank with jokers last', () => {
    expect(sortHand(hand, 'suit')).toEqual(['AH0', '3H0', '3H1', '3S0', 'KD0', '9C0', 'X0']);
  });

  it('sorts by rank then suit with jokers last', () => {
    expect(sortHand(hand, 'rank')).toEqual(['AH0', '3H0', '3H1', '3S0', '9C0', 'KD0', 'X0']);
  });

  it('keeps a custom order, drops cards that left and appends new ones', () => {
    expect(keepOrder(['9C0', 'X0', 'GONE', 'AH0'], ['AH0', 'X0', '9C0', '2D0'])).toEqual([
      '9C0',
      'X0',
      'AH0',
      '2D0',
    ]);
    expect(arrange(['AH0', '2D0'], 'custom', ['2D0'])).toEqual(['2D0', 'AH0']);
  });

  it('never loses or duplicates a card', () => {
    for (const mode of ['rank', 'suit', 'custom'] as const) {
      expect([...arrange(hand, mode, ['X0', '9C0'])].sort()).toEqual([...hand].sort());
    }
  });
});

describe('handLayout', () => {
  it('lays cards side by side when there is room', () => {
    expect(handLayout(5, 1000, 80, 40)).toEqual({ perRow: 5, rows: 1, step: 86 });
  });

  it('overlaps cards to fit one row', () => {
    const layout = handLayout(14, 800, 80, 40);
    expect(layout.rows).toBe(1);
    expect(layout.step).toBeLessThan(80);
    expect(80 + 13 * layout.step).toBeLessThanOrEqual(800);
  });

  it('uses more rows rather than squeezing cards too far', () => {
    const layout = handLayout(14, 358, 63, 31.5);
    expect(layout.rows).toBe(2);
    expect(layout.perRow).toBe(7);
    expect(layout.step).toBeGreaterThanOrEqual(31.5);
    expect(63 + (layout.perRow - 1) * layout.step).toBeLessThanOrEqual(358);
    expect(intoRows([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], layout.perRow)).toEqual([
      [1, 2, 3, 4, 5, 6, 7],
      [8, 9, 10, 11, 12, 13, 14],
    ]);
  });

  it('copes with a very large hand and with no room at all', () => {
    const big = handLayout(30, 358, 63, 31.5);
    expect(big.rows * big.perRow).toBeGreaterThanOrEqual(30);
    expect(63 + (big.perRow - 1) * big.step).toBeLessThanOrEqual(358);
    expect(handLayout(14, 0, 63, 31.5).rows).toBe(1);
  });
});
