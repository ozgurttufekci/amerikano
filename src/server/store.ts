/**
 * Where tables are kept. One document per table, replaced as a whole with a
 * version check so that two server instances cannot overwrite each other,
 * plus a channel per table that carries every change to whoever is listening.
 */

import type { GameEvent, GameState } from '../engine';
import type { Reaction, RoomPhase, RoomSettings } from '../protocol';

export interface SeatDoc {
  name: string;
  bot: boolean;
  /** SHA-256 of the seat's secret token; empty for bots and for players who left. */
  tokenHash: string;
  /**
   * The event streams that are open for this seat, and when each was opened.
   * A player can have several: two tabs, or a new stream that takes over
   * from an old one.
   */
  conns: { id: string; at: number }[];
  /** When the last stream closed without another one being open. */
  goneAt: number | null;
  away: boolean;
  left: boolean;
}

export interface RoomDoc {
  code: string;
  version: number;
  createdAt: number;
  updatedAt: number;
  phase: RoomPhase;
  /** Seat index of the host. */
  host: number;
  settings: RoomSettings;
  seats: SeatDoc[];
  game: GameState | null;
}

export type RoomMessage =
  | { kind: 'update'; room: RoomDoc; events: GameEvent[] }
  | { kind: 'fx'; reaction: Reaction }
  | { kind: 'gone' };

export type RoomListener = (message: RoomMessage) => void;

export interface RoomStore {
  readonly kind: 'memory' | 'redis';
  get(code: string): Promise<RoomDoc | null>;
  /** Stores a new table; false if the code is taken. */
  create(room: RoomDoc): Promise<boolean>;
  /** Replaces a table if its stored version is still `expectedVersion`, and tells listeners. */
  replace(room: RoomDoc, expectedVersion: number, events: GameEvent[]): Promise<boolean>;
  /** Deletes a table if its stored version is still `expectedVersion`, and tells listeners. */
  remove(code: string, expectedVersion: number): Promise<boolean>;
  publish(code: string, message: RoomMessage): Promise<void>;
  subscribe(code: string, listener: RoomListener): Promise<() => void>;
  /** Round-trip time to the store in milliseconds. */
  ping(): Promise<number>;
  /**
   * Sends a message through a channel and waits for it to come back: the
   * path every update takes to reach the players. Returns the time it took
   * in milliseconds; rejects if the message does not arrive.
   */
  echo(timeoutMs?: number): Promise<number>;
  close(): Promise<void>;
}

/** Tables are forgotten this long after their last change. */
export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;

interface Entry {
  json: string;
  version: number;
  expires: number;
}

/** Keeps tables in this process. For local development and tests. */
export class MemoryStore implements RoomStore {
  readonly kind = 'memory' as const;
  private readonly rooms = new Map<string, Entry>();
  private readonly listeners = new Map<string, Set<RoomListener>>();

  constructor(private readonly now: () => number = Date.now) {}

  private live(code: string): Entry | null {
    const entry = this.rooms.get(code);
    if (!entry) return null;
    if (entry.expires <= this.now()) {
      this.rooms.delete(code);
      return null;
    }
    return entry;
  }

  private emit(code: string, message: RoomMessage): void {
    const targets = this.listeners.get(code);
    if (!targets || targets.size === 0) return;
    // Delivered later and as a copy, like a message from another process.
    const json = JSON.stringify(message);
    queueMicrotask(() => {
      for (const listener of [...targets]) listener(JSON.parse(json) as RoomMessage);
    });
  }

  async get(code: string): Promise<RoomDoc | null> {
    const entry = this.live(code);
    return entry ? (JSON.parse(entry.json) as RoomDoc) : null;
  }

  async create(room: RoomDoc): Promise<boolean> {
    if (this.live(room.code)) return false;
    if (this.rooms.size > 500) {
      for (const code of [...this.rooms.keys()]) this.live(code);
    }
    this.rooms.set(room.code, {
      json: JSON.stringify(room),
      version: room.version,
      expires: this.now() + ROOM_TTL_MS,
    });
    return true;
  }

  async replace(room: RoomDoc, expectedVersion: number, events: GameEvent[]): Promise<boolean> {
    const entry = this.live(room.code);
    if (!entry || entry.version !== expectedVersion) return false;
    this.rooms.set(room.code, {
      json: JSON.stringify(room),
      version: room.version,
      expires: this.now() + ROOM_TTL_MS,
    });
    this.emit(room.code, { kind: 'update', room, events });
    return true;
  }

  async remove(code: string, expectedVersion: number): Promise<boolean> {
    const entry = this.live(code);
    if (!entry || entry.version !== expectedVersion) return false;
    this.rooms.delete(code);
    this.emit(code, { kind: 'gone' });
    return true;
  }

  async publish(code: string, message: RoomMessage): Promise<void> {
    this.emit(code, message);
  }

  async subscribe(code: string, listener: RoomListener): Promise<() => void> {
    let targets = this.listeners.get(code);
    if (!targets) {
      targets = new Set();
      this.listeners.set(code, targets);
    }
    targets.add(listener);
    return () => {
      targets.delete(listener);
      if (targets.size === 0) this.listeners.delete(code);
    };
  }

  async ping(): Promise<number> {
    return 0;
  }

  async echo(): Promise<number> {
    return 0;
  }

  async close(): Promise<void> {
    this.rooms.clear();
    this.listeners.clear();
  }
}
