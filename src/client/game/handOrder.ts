/** The order in which the player's cards are shown. */

import { SUITS, parseCard, type CardId } from '../../engine';
import type { SortMode } from '../prefs';

function key(id: CardId, mode: 'rank' | 'suit'): number {
  const card = parseCard(id);
  if (card.joker) return 10_000;
  const suit = SUITS.indexOf(card.suit!);
  return mode === 'suit' ? suit * 100 + card.rank : card.rank * 10 + suit;
}

/** By suit then rank, or by rank then suit; jokers last. Copies of a card keep their order. */
export function sortHand(hand: readonly CardId[], mode: 'rank' | 'suit'): CardId[] {
  return hand
    .map((id, index) => ({ id, index, key: key(id, mode) }))
    .sort((a, b) => a.key - b.key || a.index - b.index)
    .map((entry) => entry.id);
}

/**
 * The player's own arrangement brought up to date with the hand: cards that
 * are gone drop out, new cards go to the right-hand end.
 */
export function keepOrder(order: readonly CardId[], hand: readonly CardId[]): CardId[] {
  const inHand = new Set(hand);
  const kept = order.filter((id) => inHand.has(id));
  const known = new Set(kept);
  return [...kept, ...hand.filter((id) => !known.has(id))];
}

export function arrange(
  hand: readonly CardId[],
  mode: SortMode,
  custom: readonly CardId[],
): CardId[] {
  return mode === 'custom' ? keepOrder(custom, hand) : sortHand(hand, mode);
}

export interface HandLayout {
  /** Cards per row. */
  perRow: number;
  rows: number;
  /** Distance from one card's left edge to the next. */
  step: number;
}

/**
 * Fits `count` cards of width `cardWidth` into `width`: side by side when
 * there is room, overlapping when there is not, and in more rows when the
 * overlap would leave less than `minStep` of each card showing.
 */
export function handLayout(
  count: number,
  width: number,
  cardWidth: number,
  minStep: number,
  gap = 6,
): HandLayout {
  if (count <= 1 || width <= cardWidth)
    return { perRow: Math.max(1, count), rows: 1, step: cardWidth + gap };
  const most = Math.max(1, Math.floor((width - cardWidth) / minStep) + 1);
  const rows = Math.ceil(count / most);
  const perRow = Math.ceil(count / rows);
  const step =
    perRow > 1 ? Math.min(cardWidth + gap, (width - cardWidth) / (perRow - 1)) : cardWidth + gap;
  return { perRow, rows, step: Math.floor(step * 100) / 100 };
}

/** Splits cards into the rows of a layout. */
export function intoRows<T>(cards: readonly T[], perRow: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < cards.length; i += perRow) rows.push(cards.slice(i, i + perRow));
  return rows;
}
