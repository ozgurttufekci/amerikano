/**
 * Computer players. A bot decides from a PlayerView, so it only knows what a
 * person in that seat could see: its own hand and the public table.
 */

import { cardPoints, isJoker, parseCard, type CardId } from './cards';
import { contractFor, isFinishRound } from './contracts';
import { MAX_RUN, MAX_SET, layOffOptions, swapIndex, type MeldSpec } from './melds';
import { contractProgress, largestMeld, solveFinish } from './solve';
import type { Action, PlayerView } from './types';

/** After this many turns per player in a round, bots stop being predictable. */
const STALE_TURNS_PER_PLAYER = 14;

function positions(rank: number): number[] {
  return rank === 1 ? [1, 14] : [rank];
}

/** Smallest distance between two ranks in a run, with the ace at either end. */
function runDistance(a: number, b: number): number {
  let best = 99;
  for (const p of positions(a))
    for (const q of positions(b)) best = Math.min(best, Math.abs(p - q));
  return best;
}

interface Mates {
  /** Other suits of the same rank in the hand. */
  set: number;
  /** Same-suit neighbours: 2 for each adjacent rank, 1 for each rank one further away. */
  run: number;
}

function matesOf(card: CardId, hand: readonly CardId[]): Mates {
  const me = parseCard(card);
  const suits = new Set<string>();
  const near = new Map<number, number>();
  for (const id of hand) {
    if (id === card || isJoker(id)) continue;
    const other = parseCard(id);
    if (other.rank === me.rank && other.suit !== me.suit) suits.add(other.suit!);
    if (other.suit === me.suit && other.rank !== me.rank) {
      const distance = runDistance(me.rank, other.rank);
      if (distance <= 2) near.set(other.rank, distance === 1 ? 2 : 1);
    }
  }
  let run = 0;
  for (const weight of near.values()) run += weight;
  return { set: suits.size, run };
}

/** True when the card makes a meld of three real cards with two cards of the hand. */
function completesMeld(card: CardId, hand: readonly CardId[]): boolean {
  const me = parseCard(card);
  const suits = new Set<string>();
  const present = new Set<number>();
  for (const id of hand) {
    if (id === card || isJoker(id)) continue;
    const other = parseCard(id);
    if (other.rank === me.rank && other.suit !== me.suit) suits.add(other.suit!);
    if (other.suit === me.suit) for (const p of positions(other.rank)) present.add(p);
  }
  if (suits.size >= 2) return true;
  const has = (p: number): boolean => present.has(p);
  return positions(me.rank).some(
    (p) => (has(p - 2) && has(p - 1)) || (has(p - 1) && has(p + 1)) || (has(p + 1) && has(p + 2)),
  );
}

function wantedKinds(view: PlayerView): { sets: boolean; runs: boolean } {
  const me = view.players[view.seat];
  if (me.opened || isFinishRound(view.roundNo)) return { sets: true, runs: true };
  const reqs = contractFor(view.roundNo);
  return {
    sets: reqs.some((req) => req.kind === 'set'),
    runs: reqs.some((req) => req.kind === 'run'),
  };
}

function isStale(view: PlayerView): boolean {
  return view.turns > STALE_TURNS_PER_PLAYER * view.players.length;
}

/** A repeatable pseudo-random number from what the bot can see. */
function roll(view: PlayerView): number {
  let h = (view.turns * 2654435761 + view.seat * 40503 + view.hand.length * 97) >>> 0;
  for (const id of view.hand)
    h = (Math.imul(h ^ id.charCodeAt(0), 16777619) + id.charCodeAt(1)) >>> 0;
  return h;
}

function findFinish(hand: readonly CardId[]): { melds: MeldSpec[]; discard: CardId } | null {
  // Try jokers first (going out on a joker doubles the others), then expensive cards.
  const order = [...hand].sort(
    (a, b) => Number(isJoker(b)) - Number(isJoker(a)) || cardPoints(b) - cardPoints(a),
  );
  const tried = new Set<string>();
  for (const discard of order) {
    const face = isJoker(discard) ? 'X' : discard.slice(0, 2);
    if (tried.has(face)) continue;
    tried.add(face);
    const melds = solveFinish(hand.filter((id) => id !== discard));
    if (melds) return { melds, discard };
  }
  return null;
}

function canLayOff(view: PlayerView, card: CardId): boolean {
  return view.melds.some((meld) => layOffOptions(meld, [card]).length > 0);
}

/** True when some meld on the table could still take another card. */
function tableHasRoom(view: PlayerView): boolean {
  return view.melds.some((meld) =>
    meld.kind === 'set' ? meld.cards.length < MAX_SET : meld.cards.length < MAX_RUN,
  );
}

function pickDiscard(view: PlayerView): CardId {
  const hand = view.hand;
  const me = view.players[view.seat];

  // Dead end: nothing on the table can take a card, the hand is too small
  // for a new meld and, with two players, nobody can steal. The round will
  // end when the stock runs out, so hold the cheapest cards.
  if (me.opened && view.players.length === 2 && hand.length <= 3 && !tableHasRoom(view)) {
    return [...hand].sort((a, b) => cardPoints(b) - cardPoints(a))[0];
  }

  const reals = hand.filter((id) => !isJoker(id));
  if (reals.length === 0) return hand[0];

  const wanted = wantedKinds(view);
  const kept = new Set<CardId>();
  if (!me.opened && !isFinishRound(view.roundNo)) {
    for (const meld of contractProgress(hand, contractFor(view.roundNo)).melds) {
      if (meld) for (const id of meld.cards) kept.add(id);
    }
  }
  if (me.opened) for (const id of reals) if (canLayOff(view, id)) kept.add(id);

  // When a round drags on, holding on to the same hopeful cards can keep
  // everyone stuck, so now and then throw something else instead.
  if (isStale(view)) {
    const loose = reals.filter((id) => !kept.has(id));
    const n = roll(view);
    if (loose.length > 0 && n % 3 === 0) return loose[(n >>> 8) % loose.length];
  }

  let best = reals[0];
  let bestScore = Infinity;
  for (const card of reals) {
    const mates = matesOf(card, hand);
    let score = 0;
    if (wanted.sets) score += 3 * Math.min(mates.set, 2);
    if (wanted.runs) score += 2 * Math.min(mates.run, 4);
    if (kept.has(card)) score += 100;
    // Among equally useless cards, throw the most expensive.
    score -= cardPoints(card) / 100;
    if (score < bestScore) {
      bestScore = score;
      best = card;
    }
  }
  return best;
}

/**
 * Take the discard only when it is put to use at once. Taking a card that
 * merely looks promising lets two bots pass the same cards back and forth.
 */
function shouldTakeDiscard(view: PlayerView): boolean {
  const top = view.discardTop;
  if (!top) return false;
  const hand = view.hand;
  const me = view.players[view.seat];

  if (isJoker(top)) {
    if (!me.opened || isFinishRound(view.roundNo)) return true;
    // After opening a joker is only worth taking if it can go straight back down.
    return canLayOff(view, top) || hand.length >= 3;
  }

  if (isFinishRound(view.roundNo)) {
    if (findFinish([...hand, top])) return true;
    return !isStale(view) && completesMeld(top, hand);
  }

  if (!me.opened) {
    const reqs = contractFor(view.roundNo);
    const before = contractProgress(hand, reqs).satisfied;
    return contractProgress([...hand, top], reqs).satisfied > before;
  }

  if (canLayOff(view, top)) return true;
  return hand.length >= 3 && completesMeld(top, hand);
}

function choosePlay(view: PlayerView): Action {
  const hand = view.hand;
  const me = view.players[view.seat];

  if (isFinishRound(view.roundNo)) {
    const finish = findFinish(hand);
    if (finish) return { type: 'finish', melds: finish.melds, discard: finish.discard };
    return { type: 'discard', card: pickDiscard(view) };
  }

  if (!me.opened) {
    const reqs = contractFor(view.roundNo);
    const progress = contractProgress(hand, reqs);
    if (progress.complete) {
      const melds = progress.melds as MeldSpec[];
      const used = melds.reduce((sum, meld) => sum + meld.cards.length, 0);
      if (hand.length - used >= 1) return { type: 'open', melds };
    }
    return { type: 'discard', card: pickDiscard(view) };
  }

  if (!view.openedThisTurn) {
    for (const meld of view.melds) {
      for (const card of hand) {
        if (!isJoker(card) && swapIndex(meld, card) >= 0) {
          return { type: 'swap', meldId: meld.id, card };
        }
      }
    }

    // A move strands the bot when it leaves one or two cards in hand (too few
    // for a new meld) and no meld on the table that could take a card.
    const strands = (used: number, roomAfter: boolean): boolean => {
      const left = hand.length - used;
      return left !== 1 && left - 1 <= 2 && !roomAfter;
    };
    const room = (size: number, kind: 'set' | 'run'): boolean =>
      kind === 'set' ? size < MAX_SET : size < MAX_RUN;

    // A new meld, always keeping one card back for the discard.
    if (hand.length >= 4) {
      const jokers = hand.filter((id) => isJoker(id)).length;
      let found = largestMeld(hand, jokers, hand.length - 1);
      if (
        found &&
        strands(
          found.spec.cards.length,
          tableHasRoom(view) || room(found.spec.cards.length, found.spec.kind),
        )
      ) {
        // A meld of three always leaves room for more.
        found = largestMeld(hand, jokers, 3);
      }
      if (found) return { type: 'meld', meld: found.spec };
    }

    if (hand.length >= 2) {
      // Real cards first, so that a joker can be kept for the final discard.
      const order = [...hand].sort(
        (a, b) => Number(isJoker(a)) - Number(isJoker(b)) || cardPoints(b) - cardPoints(a),
      );
      for (const card of order) {
        for (const meld of view.melds) {
          const options = layOffOptions(meld, [card]);
          if (options.length === 0) continue;
          const roomAfter =
            room(meld.cards.length + 1, meld.kind) ||
            view.melds.some((other) => other !== meld && room(other.cards.length, other.kind));
          if (strands(1, roomAfter)) continue;
          const option = options[0];
          return option.kind === 'run'
            ? { type: 'layoff', meldId: meld.id, cards: [card], lo: option.lo }
            : { type: 'layoff', meldId: meld.id, cards: [card] };
        }
      }
    }
  }

  return { type: 'discard', card: pickDiscard(view) };
}

/** The next action for a bot whose turn it is. */
export function chooseBotAction(view: PlayerView): Action {
  if (view.phase === 'draw') return shouldTakeDiscard(view) ? { type: 'take' } : { type: 'draw' };
  return choosePlay(view);
}

/** Whether a bot wants to claim the discard out of turn, at the cost of a penalty card. */
export function botWantsSteal(view: PlayerView): boolean {
  const offer = view.steal;
  if (!offer || !offer.eligible.includes(view.seat)) return false;
  if (isFinishRound(view.roundNo)) return false;
  const me = view.players[view.seat];
  const hand = view.hand;

  if (!me.opened) {
    const reqs = contractFor(view.roundNo);
    const before = contractProgress(hand, reqs);
    if (before.complete) return false;
    const after = contractProgress([...hand, offer.card], reqs);
    return after.complete || (after.satisfied > before.satisfied && hand.length <= 14);
  }

  // After opening, a bot only steals to get out of a dead end: with one or
  // two cards and no meld on the table that can take a card, the only way
  // to go out is to rebuild a hand big enough for a new meld.
  if (hand.length > 2 || tableHasRoom(view)) return false;
  if (hand.some((id) => isJoker(id))) return true;
  const mates = matesOf(offer.card, hand);
  return mates.set > 0 || mates.run > 0;
}
