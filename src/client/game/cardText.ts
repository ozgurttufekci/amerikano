/** Cards as text: for messages, labels and screen readers. */

import { contractFor, isFinishRound, parseCard, type CardId, type Requirement } from '../../engine';
import type { Key, Translate } from '../i18n';

export const SUIT_GLYPH = { H: '♥', S: '♠', D: '♦', C: '♣' } as const;

const RANK_TEXT = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export function rankText(rank: number): string {
  return RANK_TEXT[rank] ?? '';
}

/** "7♥", "10♠", "Joker": the same in every language. */
export function cardText(id: CardId): string {
  const card = parseCard(id);
  if (card.joker) return 'Joker';
  return `${rankText(card.rank)}${SUIT_GLYPH[card.suit!]}`;
}

/** "Seven of hearts", for screen readers. */
export function cardName(id: CardId, t: Translate): string {
  const card = parseCard(id);
  if (card.joker) return t('card.joker');
  const rank =
    card.rank === 1 || card.rank > 10 ? t(`rank.${card.rank}` as Key) : String(card.rank);
  return t('card.of', { rank, suit: t(`suit.${card.suit!}`) });
}

export function requirementText(req: Requirement, t: Translate): string {
  return t(`contract.${req.kind}${req.size}` as Key);
}

/** "Set of 3 + Run of 3", or "Finish from hand" for the last round. */
export function contractText(round: number, t: Translate): string {
  if (isFinishRound(round)) return t('contract.finish');
  return contractFor(round)
    .map((req) => requirementText(req, t))
    .join(' + ');
}

export function countCards(n: number, t: Translate): string {
  return n === 1 ? t('cards.one') : t('cards.other', { n });
}

export function countPoints(n: number, t: Translate): string {
  return n === 1 ? t('points.one') : t('points.other', { n });
}
