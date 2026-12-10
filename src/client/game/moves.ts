/**
 * What the player can do right now with the cards they have selected. This
 * mirrors the engine's rules so that the table can offer only legal moves
 * and explain the rest; the server still checks everything.
 */

import {
  contractFor,
  contractProgress,
  isFinishRound,
  isJoker,
  layOffOptions,
  parseCard,
  rankAt,
  readings,
  solveContract,
  solveFinish,
  swapIndex,
  type CardId,
  type ContractProgress,
  type MeldSpec,
  type PlayerView,
  type Suit,
  type TableMeld,
} from '../../engine';

export interface Target {
  meld: TableMeld;
  /** The melds that adding the selected cards would make; more than one means a choice. */
  layoffs: MeldSpec[];
  /** Index of the joker that the selected card can replace, or -1. */
  swap: number;
}

export interface Moves {
  /** It is this player's turn in a round that is being played. */
  myTurn: boolean;
  canDraw: boolean;
  canTake: boolean;
  /** This player's turn, card drawn: melding and discarding are possible. */
  playing: boolean;
  /** The player has not opened yet in a round with a contract. */
  mayOpen: boolean;
  /** The player opened in an earlier turn, so new melds, lay-offs and swaps are allowed. */
  mayMeld: boolean;
  /** The finish-from-hand round. */
  mayFinish: boolean;
  /** Every way the selected cards are exactly the contract. */
  openings: MeldSpec[][];
  /** Every way the selected cards are one new meld. */
  melds: MeldSpec[];
  /** Melds on the table that the selected cards fit, by meld id. */
  targets: Map<string, Target>;
  /** The selected card, when discarding it is possible now. */
  discard: CardId | null;
  /** The other players may still claim the discard, which blocks discarding. */
  stealPending: boolean;
  /** The melds that finish the round when the selected card is discarded. */
  finish: MeldSpec[] | null;
}

export function movesFor(view: PlayerView, selected: readonly CardId[]): Moves {
  const myTurn = view.status === 'playing' && view.turn === view.seat;
  const drawing = myTurn && view.phase === 'draw';
  const playing = myTurn && view.phase === 'play';
  const finishRound = isFinishRound(view.roundNo);
  const opened = view.players[view.seat]?.opened ?? false;
  const mayOpen = playing && !finishRound && !opened;
  const mayMeld = playing && !finishRound && opened && !view.openedThisTurn;
  const mayFinish = playing && finishRound;
  const stealPending = playing && view.steal !== null;
  const keepsOne = view.hand.length - selected.length >= 1;

  const moves: Moves = {
    myTurn,
    canDraw: drawing && view.stockCount > 0,
    canTake: drawing && view.discardTop !== null,
    playing,
    mayOpen,
    mayMeld,
    mayFinish,
    openings: [],
    melds: [],
    targets: new Map(),
    discard: null,
    stealPending,
    finish: null,
  };
  if (!playing || selected.length === 0) return moves;

  if (selected.length === 1) {
    if (!stealPending) moves.discard = selected[0];
    if (mayFinish && !stealPending) {
      moves.finish = solveFinish(view.hand.filter((id) => id !== selected[0]));
    }
  }
  if (mayOpen && keepsOne) moves.openings = solveContract(selected, contractFor(view.roundNo));
  if (mayMeld) {
    if (keepsOne && selected.length >= 3) moves.melds = readings(selected);
    for (const meld of view.melds) {
      const layoffs = keepsOne ? layOffOptions(meld, selected) : [];
      const swap = selected.length === 1 ? swapIndex(meld, selected[0]) : -1;
      if (layoffs.length > 0 || swap >= 0) moves.targets.set(meld.id, { meld, layoffs, swap });
    }
  }
  return moves;
}

/** How far a hand is towards a round's contract; null when there is nothing to open. */
export function openingHint(
  hand: readonly CardId[],
  round: number,
  opened: boolean,
): ContractProgress | null {
  if (opened || isFinishRound(round)) return null;
  return contractProgress(hand, contractFor(round));
}

/**
 * The cards that could be the last discard of a finish from hand: without
 * any one of them the rest of the hand splits into sets and runs. Jokers
 * come first, because going out on a joker doubles what the others score.
 * Copies of the same card are listed once.
 */
export function finishDiscards(hand: readonly CardId[]): CardId[] {
  const out: CardId[] = [];
  const tried = new Set<string>();
  for (const discard of hand) {
    const face = isJoker(discard) ? 'X' : discard.slice(0, 2);
    if (tried.has(face)) continue;
    tried.add(face);
    if (solveFinish(hand.filter((id) => id !== discard))) out.push(discard);
  }
  return out.sort((a, b) => Number(isJoker(b)) - Number(isJoker(a)));
}

/** What the card at `index` of a meld is, or stands for if it is a joker. */
export function cellOf(spec: MeldSpec, index: number): { rank: number; suit: Suit | null } {
  const real = spec.cards.find((id) => !isJoker(id));
  const first = real ? parseCard(real) : null;
  if (spec.kind === 'run') return { rank: rankAt(spec.lo + index), suit: first?.suit ?? null };
  return { rank: first?.rank ?? 0, suit: null };
}
