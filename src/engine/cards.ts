/**
 * Cards.
 *
 * A card id is unique within a game so that the copies of a card that come
 * from different decks can be told apart: rank, suit, deck index ("7H0",
 * "TS1") or "X" plus a number for a joker ("X3").
 */

export type Suit = 'H' | 'S' | 'D' | 'C';
export type CardId = string;

/** Display order: alternates red and black. */
export const SUITS: readonly Suit[] = ['H', 'S', 'D', 'C'];

const RANK_CHARS = 'A23456789TJQK';
const CARD_ID = /^(?:[A2-9TJQK][HSDC][0-2]|X[0-5])$/;

export const HAND_SIZE = 13;
export const JOKER_POINTS = 25;

export interface Card {
  id: CardId;
  joker: boolean;
  /** 1 (ace) to 13 (king); 0 for a joker. */
  rank: number;
  suit: Suit | null;
}

const parsed = new Map<CardId, Card>();

export function isValidCardId(id: unknown): id is CardId {
  return typeof id === 'string' && CARD_ID.test(id);
}

export function parseCard(id: CardId): Card {
  let card = parsed.get(id);
  if (!card) {
    if (!isValidCardId(id)) throw new Error(`Invalid card id: ${String(id)}`);
    card =
      id[0] === 'X'
        ? { id, joker: true, rank: 0, suit: null }
        : { id, joker: false, rank: RANK_CHARS.indexOf(id[0]) + 1, suit: id[1] as Suit };
    parsed.set(id, card);
  }
  return card;
}

export function isJoker(id: CardId): boolean {
  return id.charCodeAt(0) === 88; // 'X'
}

export function makeCardId(rank: number, suit: Suit, deck: number): CardId {
  return `${RANK_CHARS[rank - 1]}${suit}${deck}`;
}

export function makeJokerId(n: number): CardId {
  return `X${n}`;
}

/** Penalty points for a card left in hand when a round ends. */
export function cardPoints(id: CardId): number {
  const card = parseCard(id);
  if (card.joker) return JOKER_POINTS;
  if (card.rank === 1) return 11;
  return card.rank >= 10 ? 10 : card.rank;
}

export function handPoints(hand: readonly CardId[]): number {
  let total = 0;
  for (const id of hand) total += cardPoints(id);
  return total;
}

/** Two decks and four jokers for up to four players; three decks and six jokers for five or six. */
export function deckCountFor(players: number): number {
  return players >= 5 ? 3 : 2;
}

export function buildDeck(players: number): CardId[] {
  const decks = deckCountFor(players);
  const cards: CardId[] = [];
  for (let deck = 0; deck < decks; deck++) {
    for (const suit of SUITS) {
      for (let rank = 1; rank <= 13; rank++) cards.push(makeCardId(rank, suit, deck));
    }
  }
  for (let n = 0; n < decks * 2; n++) cards.push(makeJokerId(n));
  return cards;
}
