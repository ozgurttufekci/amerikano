/**
 * Engine types: game state, actions, events and the per-player view.
 *
 * Everything here is plain JSON so a game can be stored and sent as is.
 */

import type { CardId } from './cards';
import type { MeldSpec, TableMeld } from './melds';
import type { RngState } from './rng';

export interface GameConfig {
  /** Time a player has for a turn; 0 turns the timer off. */
  turnMs: number;
  /** How long other players have to claim the discard once the player to move has drawn. */
  stealMs: number;
  /** Pause between a bot's actions. */
  botMs: number;
  /** Pause between rounds. */
  breakMs: number;
  /** A timer that is overdue by more than this means nobody was watching; timers restart. */
  stallMs: number;
}

export const DEFAULT_CONFIG: GameConfig = {
  turnMs: 90_000,
  stealMs: 4_000,
  botMs: 1_100,
  breakMs: 15_000,
  stallMs: 20_000,
};

export interface PlayerState {
  /** A computer player. */
  bot: boolean;
  /** A human seat that is being played by the computer for now. */
  auto: boolean;
  /** Consecutive turns ended by the timer. */
  missed: number;
}

export type StealAnswer = 'want' | 'pass';

export interface StealOffer {
  card: CardId;
  /** Seat that discarded the card; null for the card turned up at the deal. */
  from: number | null;
  /** Seats that may claim the card: everyone but the discarder and the player to move. */
  eligible: number[];
  answers: Record<number, StealAnswer>;
  /** Set once the player to move has drawn from the stock. */
  settleAt: number | null;
}

export interface RoundState {
  no: number;
  starter: number;
  turn: number;
  phase: 'draw' | 'play';
  /** Top of the pile is the last element. */
  stock: CardId[];
  discard: CardId[];
  hands: CardId[][];
  opened: boolean[];
  /** The player to move opened during this turn and may now only discard. */
  openedThisTurn: boolean;
  /** The card the player to move drew this turn. */
  drawn: CardId | null;
  melds: TableMeld[];
  meldSeq: number;
  steal: StealOffer | null;
  turnStartedAt: number;
  turnDeadline: number | null;
  botAt: number | null;
  /** Turns played so far in this round. */
  turns: number;
  /** Times the discard pile has been shuffled into a new stock this round. */
  reshuffles: number;
}

export interface RoundResult {
  no: number;
  /** Null when the cards ran out and nobody won. */
  winner: number | null;
  /** The winner went out by discarding a joker, which doubles everyone else's penalty. */
  jokerFinish: boolean;
  /** What each player was left holding. */
  hands: CardId[][];
  /** Value of each leftover hand before any doubling. */
  points: number[];
  /** Penalty scored by each player this round. */
  penalties: number[];
}

export type GameStatus = 'playing' | 'roundEnd' | 'over';

export interface GameState {
  config: GameConfig;
  players: PlayerState[];
  rng: RngState;
  status: GameStatus;
  firstRound: number;
  round: RoundState;
  /** Penalties by round (index round - 1) and seat; null for rounds not played. */
  scores: (number[] | null)[];
  last: RoundResult | null;
  nextRoundAt: number | null;
  ready: boolean[];
  /** Times a bot chose an illegal action and a safe default was played instead. */
  botFaults: number;
}

export type Action =
  | { type: 'draw' }
  | { type: 'take' }
  | { type: 'steal'; want: boolean }
  | { type: 'open'; melds: MeldSpec[] }
  | { type: 'meld'; meld: MeldSpec }
  | { type: 'layoff'; meldId: string; cards: CardId[]; lo?: number }
  | { type: 'swap'; meldId: string; card: CardId }
  | { type: 'discard'; card: CardId }
  | { type: 'finish'; melds: MeldSpec[]; discard: CardId }
  | { type: 'ready' };

export type GameEvent =
  | { t: 'deal'; round: number; starter: number }
  | { t: 'draw'; seat: number; from: 'stock' | 'discard'; card: CardId | null }
  | { t: 'steal'; seat: number; card: CardId; penalty: CardId | null; penalised: boolean }
  | { t: 'open'; seat: number; melds: string[] }
  | { t: 'meld'; seat: number; meld: string }
  | { t: 'layoff'; seat: number; meld: string; cards: CardId[] }
  | { t: 'swap'; seat: number; meld: string; card: CardId }
  | { t: 'discard'; seat: number; card: CardId; auto: boolean }
  | { t: 'timeout'; seat: number }
  | { t: 'reshuffle' }
  | { t: 'roundEnd'; round: number; winner: number | null; jokerFinish: boolean }
  | { t: 'gameOver' };

export interface StepResult {
  state: GameState;
  events: GameEvent[];
}

export type ErrorCode =
  | 'game_over'
  | 'between_rounds'
  | 'not_between_rounds'
  | 'not_your_turn'
  | 'wrong_phase'
  | 'no_discard'
  | 'stock_empty'
  | 'card_not_in_hand'
  | 'duplicate_cards'
  | 'invalid_meld'
  | 'contract_mismatch'
  | 'already_opened'
  | 'not_opened'
  | 'opened_this_turn'
  | 'must_keep_card'
  | 'no_melds_in_final_round'
  | 'final_round_only'
  | 'finish_incomplete'
  | 'steal_pending'
  | 'no_steal_offer'
  | 'not_eligible'
  | 'unknown_meld'
  | 'cannot_lay_off'
  | 'ambiguous_lay_off'
  | 'cannot_swap'
  | 'bad_action';

export class EngineError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode) {
    super(code);
    this.name = 'EngineError';
    this.code = code;
  }
}

export interface PlayerPublic {
  handCount: number;
  opened: boolean;
  bot: boolean;
  auto: boolean;
  missed: number;
}

export interface StealView {
  card: CardId;
  from: number | null;
  eligible: number[];
  /** The viewer's own answer; other players' answers stay hidden. */
  mine: StealAnswer | null;
  settleAt: number | null;
}

/** Everything one player is allowed to know. */
export interface PlayerView {
  seat: number;
  status: GameStatus;
  roundNo: number;
  firstRound: number;
  starter: number;
  turn: number;
  phase: 'draw' | 'play';
  hand: CardId[];
  drawn: CardId | null;
  openedThisTurn: boolean;
  players: PlayerPublic[];
  stockCount: number;
  discardTop: CardId | null;
  discardCount: number;
  melds: TableMeld[];
  steal: StealView | null;
  turns: number;
  reshuffles: number;
  turnStartedAt: number;
  turnDeadline: number | null;
  turnMs: number;
  scores: (number[] | null)[];
  totals: number[];
  last: RoundResult | null;
  nextRoundAt: number | null;
  ready: boolean[];
}
