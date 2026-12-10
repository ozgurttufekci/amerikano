/**
 * What travels between the browser and the server.
 */

import type { Action, ErrorCode, GameEvent, PlayerView } from '../engine';

export const MIN_SEATS = 2;
export const MAX_SEATS = 6;
export const MAX_NAME_LENGTH = 16;
export const CODE_LENGTH = 4;

/** Turn timer choices in seconds; 0 is off. */
export const TURN_SECONDS = [0, 45, 60, 90, 120] as const;
export type TurnSeconds = (typeof TURN_SECONDS)[number];
export const DEFAULT_TURN_SECONDS: TurnSeconds = 90;

export const REACTIONS = ['👍', '👏', '😂', '😮', '😬', '😭', '🔥', '🎉'] as const;

export type RoomPhase = 'lobby' | 'playing' | 'finished';

export interface RoomSettings {
  startingRound: number;
  turnSeconds: TurnSeconds;
}

export interface SeatView {
  name: string;
  bot: boolean;
  host: boolean;
  /** No open connection for a while. */
  away: boolean;
  /** Left the table for good; the computer plays the seat. */
  left: boolean;
}

/** The whole state of a table as one player may see it. */
export interface Snapshot {
  code: string;
  version: number;
  phase: RoomPhase;
  settings: RoomSettings;
  seats: SeatView[];
  /** The viewer's seat. */
  you: number;
  game: PlayerView | null;
  /** What happened since the previous version, for animation and sound. */
  events: GameEvent[];
  /** Server clock when this was sent, to correct for clock differences. */
  now: number;
}

/** What anyone with the code may know about a table. */
export interface RoomInfo {
  code: string;
  phase: RoomPhase;
  seats: { name: string; bot: boolean }[];
}

export type Command =
  | { op: 'leave' }
  | { op: 'settings'; settings: Partial<RoomSettings> }
  | { op: 'addBot' }
  | { op: 'removeSeat'; seat: number }
  | { op: 'start' }
  | { op: 'play'; action: Action }
  | { op: 'react'; emoji: string }
  | { op: 'rematch' }
  | { op: 'auto'; seat: number; on: boolean };

export type ApiErrorCode =
  | ErrorCode
  | 'bad_request'
  | 'name_required'
  | 'not_found'
  | 'unauthorized'
  | 'room_full'
  | 'in_progress'
  | 'not_host'
  | 'not_in_lobby'
  | 'not_playing'
  | 'not_finished'
  | 'not_enough_players'
  | 'not_allowed'
  | 'too_many_requests'
  | 'conflict'
  | 'server_error';

export interface ApiFailure {
  ok: false;
  error: ApiErrorCode;
}

export interface JoinResponse {
  ok: true;
  code: string;
  token: string;
  snapshot: Snapshot;
}

export interface CommandResponse {
  ok: true;
  /** Null once the player has left the table. */
  snapshot: Snapshot | null;
}

export interface InfoResponse {
  ok: true;
  room: RoomInfo;
}

export interface HealthResponse {
  ok: true;
  store: 'memory' | 'redis';
  /** True when games are kept in memory on a host that runs several instances. */
  volatile: boolean;
  now: number;
  node: string;
  region: string | null;
  commit: string | null;
  storeMs: number | null;
  /**
   * Only with `?deep=1`: how long a message took to travel through the
   * store's channel and back, or null if it did not arrive. Updates reach
   * the players this way.
   */
  echoMs?: number | null;
}

/** A short-lived effect shown at a seat; not part of the table state. */
export interface Reaction {
  seat: number;
  emoji: string;
  at: number;
}

/** Events on the server-sent stream. */
export type StreamEvent =
  | { event: 'snap'; data: Snapshot }
  | { event: 'fx'; data: Reaction }
  | { event: 'bye'; data: { reconnect: boolean; reason?: 'removed' | 'closed' } };
