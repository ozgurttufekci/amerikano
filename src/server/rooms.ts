/**
 * Tables: who sits where, the lobby, and every change to a game. This is the
 * only code that writes tables to the store. It knows nothing about HTTP.
 */

import { createHash, randomBytes } from 'node:crypto';
import {
  EngineError,
  advance,
  applyAction,
  createGame,
  nextDue,
  redactEvent,
  setAuto,
  viewFor,
  type GameConfig,
  type GameEvent,
} from '../engine';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  DEFAULT_TURN_SECONDS,
  MAX_NAME_LENGTH,
  MAX_SEATS,
  MIN_SEATS,
  parseName,
  type ApiErrorCode,
  type Command,
  type RoomInfo,
  type Snapshot,
} from '../protocol';
import type { RoomDoc, RoomStore, SeatDoc } from './store';

export class ApiError extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
  }
}

export interface ServiceOptions {
  now?: () => number;
  /** Overrides for game timing, mainly for tests. */
  gameConfig?: Partial<GameConfig>;
  /** A fixed seed makes every deal reproducible; for tests only. */
  seed?: readonly number[] | null;
  /** A seat is shown as away this long after its last connection closed. */
  awayAfterMs?: number;
  /** A connection that has not been renewed for this long is considered dead. */
  leaseMs?: number;
}

const BOT_NAMES = ['Ada', 'Bora', 'Cem', 'Defne', 'Ece', 'Mert'];
const MAX_WRITE_ATTEMPTS = 8;
/** The host may hand over a seat whose turn has been running this long. */
const SLOW_TURN_MS = 120_000;
/** Minimum gap between two reactions from one seat. */
const REACTION_GAP_MS = 1_200;
/** Streams remembered per seat; more than a person has tabs. */
const MAX_CONNS = 6;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newToken(): string {
  return randomBytes(16).toString('base64url');
}

function newCode(): string {
  const bytes = randomBytes(CODE_LENGTH);
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return code;
}

function newSeed(): number[] {
  const bytes = randomBytes(16);
  return [0, 4, 8, 12].map((at) => bytes.readUInt32LE(at));
}

function humanSeat(name: string, token: string, now: number): SeatDoc {
  return {
    name,
    bot: false,
    tokenHash: hashToken(token),
    conns: [],
    goneAt: now,
    away: false,
    left: false,
  };
}

function botSeat(name: string): SeatDoc {
  return {
    name,
    bot: true,
    tokenHash: '',
    conns: [],
    goneAt: null,
    away: false,
    left: false,
  };
}

/** Makes a name unique at the table by adding a number. */
function uniqueName(name: string, seats: readonly SeatDoc[]): string {
  const taken = new Set(seats.map((seat) => seat.name.toLocaleLowerCase()));
  if (!taken.has(name.toLocaleLowerCase())) return name;
  for (let n = 2; n < 20; n++) {
    const suffix = ` ${n}`;
    const base = Array.from(name)
      .slice(0, MAX_NAME_LENGTH - suffix.length)
      .join('')
      .trim();
    const candidate = `${base}${suffix}`;
    if (!taken.has(candidate.toLocaleLowerCase())) return candidate;
  }
  return name;
}

interface Change {
  room: RoomDoc;
  now: number;
  events: GameEvent[];
  /** Set to delete the table instead of saving it. */
  remove: boolean;
}

export interface Mutation<T> {
  /** The table after the change; null if it was deleted. */
  room: RoomDoc | null;
  events: GameEvent[];
  result: T;
}

export class RoomService {
  readonly now: () => number;
  private readonly gameConfig: Partial<GameConfig>;
  private readonly seed: readonly number[] | null;
  private readonly awayAfterMs: number;
  private readonly leaseMs: number;
  private readonly lastReaction = new Map<string, number>();

  constructor(
    readonly store: RoomStore,
    options: ServiceOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.gameConfig = options.gameConfig ?? {};
    this.seed = options.seed ?? null;
    this.awayAfterMs = options.awayAfterMs ?? 20_000;
    this.leaseMs = options.leaseMs ?? 330_000;
  }

  // -------------------------------------------------------------- reading

  /** The seat that holds this token, or -1. */
  seatOf(room: RoomDoc, tokenHash: string): number {
    if (!tokenHash) return -1;
    return room.seats.findIndex((seat) => !seat.bot && !seat.left && seat.tokenHash === tokenHash);
  }

  private auth(room: RoomDoc, token: string): number {
    const seat = this.seatOf(room, hashToken(token));
    if (seat < 0) throw new ApiError('unauthorized');
    return seat;
  }

  /** What one player may see of a table. */
  snapshot(room: RoomDoc, seat: number, events: readonly GameEvent[] = []): Snapshot {
    return {
      code: room.code,
      version: room.version,
      phase: room.phase,
      settings: room.settings,
      seats: room.seats.map((s, i) => ({
        name: s.name,
        bot: s.bot,
        host: i === room.host,
        away: !s.bot && s.away,
        left: s.left,
      })),
      you: seat,
      game: room.game ? viewFor(room.game, seat) : null,
      events: events.map((event) => redactEvent(event, seat)),
      now: this.now(),
    };
  }

  async info(code: string): Promise<RoomInfo | null> {
    const room = await this.store.get(code);
    if (!room) return null;
    return {
      code: room.code,
      phase: room.phase,
      seats: room.seats
        .filter((seat) => !seat.left)
        .map((seat) => ({ name: seat.name, bot: seat.bot })),
    };
  }

  /** When the table next needs an automatic step, or null. */
  nextWake(room: RoomDoc): number | null {
    let due = Infinity;
    if (room.phase === 'playing' && room.game) {
      const next = nextDue(room.game);
      if (next !== null) due = Math.min(due, next);
    }
    for (const seat of room.seats) {
      if (seat.bot || seat.left) continue;
      for (const conn of seat.conns) due = Math.min(due, conn.at + this.leaseMs);
      if (seat.conns.length === 0 && !seat.away && seat.goneAt !== null) {
        due = Math.min(due, seat.goneAt + this.awayAfterMs);
      }
    }
    return due === Infinity ? null : due;
  }

  // -------------------------------------------------------------- writing

  /** Automatic steps that are due: presence changes and the game's own timers. */
  private runDue(change: Change): void {
    const { room, now } = change;
    for (const seat of room.seats) {
      if (seat.bot || seat.left) continue;
      if (seat.conns.length > 0) {
        // A stream whose close was never recorded (its server went away)
        // counts as closed once it is older than any stream can be.
        const open = seat.conns.filter((conn) => now - conn.at < this.leaseMs);
        if (open.length === seat.conns.length) continue;
        seat.conns = open;
        if (open.length === 0) {
          seat.goneAt = now;
          seat.away = true;
        }
      } else if (!seat.away && seat.goneAt !== null && now - seat.goneAt >= this.awayAfterMs) {
        seat.away = true;
      }
    }
    if (room.phase === 'playing' && room.game) {
      const step = advance(room.game, now);
      room.game = step.state;
      change.events.push(...step.events);
      if (room.game.status === 'over') room.phase = 'finished';
    }
  }

  /**
   * Loads a table, applies due automatic steps and then `fn`, and saves the
   * result if the table has not changed in the meantime; otherwise retries.
   *
   * A write can succeed without this process hearing of it, when the
   * connection to the store drops before the answer arrives. So before
   * trying again it checks whether the table is already what it wanted to
   * write, and does not apply the change a second time.
   */
  private async mutate<T>(code: string, fn: (change: Change) => T): Promise<Mutation<T>> {
    let unconfirmed: { json: string; outcome: Mutation<T> } | null = null;
    let removing: Mutation<T> | null = null;
    for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
      const current = await this.store.get(code);
      if (!current) {
        if (removing) return removing;
        throw new ApiError('not_found');
      }
      const before = JSON.stringify(current);
      if (unconfirmed && unconfirmed.json === before) return unconfirmed.outcome;
      const change: Change = { room: current, now: this.now(), events: [], remove: false };
      this.runDue(change);
      const result = fn(change);
      const { room, events } = change;

      if (change.remove) {
        // Not if the table changed in the meantime: someone may just have sat down.
        removing = { room: null, events, result };
        if (await this.store.remove(code, room.version)) return removing;
        continue;
      }
      removing = null;
      if (JSON.stringify(room) === before) return { room, events, result };

      const expected = room.version;
      room.version = expected + 1;
      room.updatedAt = change.now;
      const outcome = { room, events, result };
      if (await this.store.replace(room, expected, events)) return outcome;
      unconfirmed = { json: JSON.stringify(room), outcome };
    }
    throw new ApiError('conflict');
  }

  async create(rawName: unknown): Promise<{ code: string; token: string; snapshot: Snapshot }> {
    const name = parseName(rawName);
    if (!name) throw new ApiError('name_required');
    const now = this.now();
    for (let attempt = 0; attempt < 30; attempt++) {
      const code = newCode();
      const token = newToken();
      const room: RoomDoc = {
        code,
        version: 1,
        createdAt: now,
        updatedAt: now,
        phase: 'lobby',
        host: 0,
        settings: { startingRound: 1, turnSeconds: DEFAULT_TURN_SECONDS },
        seats: [humanSeat(name, token, now)],
        game: null,
      };
      if (await this.store.create(room)) return { code, token, snapshot: this.snapshot(room, 0) };
    }
    throw new ApiError('server_error');
  }

  async join(
    code: string,
    rawName: unknown,
  ): Promise<{ code: string; token: string; snapshot: Snapshot }> {
    const name = parseName(rawName);
    if (!name) throw new ApiError('name_required');
    const token = newToken();
    const { room, result } = await this.mutate(code, ({ room, now }) => {
      if (room.phase !== 'lobby') throw new ApiError('in_progress');
      if (room.seats.length >= MAX_SEATS) throw new ApiError('room_full');
      room.seats.push(humanSeat(uniqueName(name, room.seats), token, now));
      return room.seats.length - 1;
    });
    return { code, token, snapshot: this.snapshot(room!, result) };
  }

  /** Records that a seat has an open event stream. */
  async connect(
    code: string,
    token: string,
    conn: string,
  ): Promise<{ room: RoomDoc; seat: number }> {
    const { room, result } = await this.mutate(code, ({ room, now }) => {
      const index = this.auth(room, token);
      const seat = room.seats[index];
      seat.conns = seat.conns.filter((open) => open.id !== conn);
      seat.conns.push({ id: conn, at: now });
      if (seat.conns.length > MAX_CONNS) seat.conns.splice(0, seat.conns.length - MAX_CONNS);
      seat.goneAt = null;
      seat.away = false;
      return index;
    });
    return { room: room!, seat: result };
  }

  /** Records that a stream closed. The seat is gone only when it has no other stream open. */
  async disconnect(code: string, tokenHash: string, conn: string): Promise<void> {
    try {
      await this.mutate(code, ({ room, now }) => {
        const index = this.seatOf(room, tokenHash);
        if (index < 0) return;
        const seat = room.seats[index];
        const open = seat.conns.filter((other) => other.id !== conn);
        if (open.length === seat.conns.length) return;
        seat.conns = open;
        if (open.length === 0) seat.goneAt = now;
      });
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
    }
  }

  /** Runs whatever automatic steps are due. Returns the table, or null if it is gone. */
  async tick(code: string): Promise<RoomDoc | null> {
    try {
      return (await this.mutate(code, () => undefined)).room;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'not_found') return null;
      throw error;
    }
  }

  /** Applies a command from a player. Returns that player's new snapshot, or null if they left. */
  async command(code: string, token: string, command: Command): Promise<Snapshot | null> {
    if (command.op === 'react') return this.react(code, token, command.emoji);

    const { room, events, result } = await this.mutate(code, (change) => {
      const { room } = change;
      const seat = this.auth(room, token);
      this.apply(change, seat, command);
      // The seat index can shift when seats are removed in the lobby.
      return command.op === 'leave' ? -1 : this.seatOf(room, hashToken(token));
    });
    if (!room || result < 0) return null;
    return this.snapshot(room, result, events);
  }

  private async react(code: string, token: string, emoji: string): Promise<Snapshot> {
    const room = await this.store.get(code);
    if (!room) throw new ApiError('not_found');
    const seat = this.auth(room, token);
    const now = this.now();
    const key = `${code}:${seat}`;
    if (now - (this.lastReaction.get(key) ?? 0) < REACTION_GAP_MS) {
      throw new ApiError('too_many_requests');
    }
    if (this.lastReaction.size > 5_000) this.lastReaction.clear();
    this.lastReaction.set(key, now);
    await this.store.publish(code, { kind: 'fx', reaction: { seat, emoji, at: now } });
    return this.snapshot(room, seat);
  }

  private apply(change: Change, seat: number, command: Command): void {
    const { room, now, events } = change;
    const isHost = seat === room.host;
    const requireHost = (): void => {
      if (!isHost) throw new ApiError('not_host');
    };
    const requireLobby = (): void => {
      if (room.phase !== 'lobby') throw new ApiError('not_in_lobby');
    };

    switch (command.op) {
      case 'settings': {
        requireHost();
        requireLobby();
        room.settings = { ...room.settings, ...command.settings };
        return;
      }

      case 'addBot': {
        requireHost();
        requireLobby();
        if (room.seats.length >= MAX_SEATS) throw new ApiError('room_full');
        const used = new Set(room.seats.map((s) => s.name.toLocaleLowerCase()));
        const name = BOT_NAMES.find((n) => !used.has(n.toLocaleLowerCase())) ?? 'Bot';
        room.seats.push(botSeat(uniqueName(name, room.seats)));
        return;
      }

      case 'removeSeat': {
        requireHost();
        requireLobby();
        if (command.seat === seat || !room.seats[command.seat]) throw new ApiError('not_allowed');
        this.removeSeat(room, command.seat);
        return;
      }

      case 'start': {
        requireHost();
        requireLobby();
        if (room.seats.length < MIN_SEATS) throw new ApiError('not_enough_players');
        const started = createGame({
          players: room.seats.map((s) => ({ bot: s.bot })),
          seed: this.seed ?? newSeed(),
          now,
          firstRound: room.settings.startingRound,
          starter: room.host,
          config: { ...this.gameConfig, turnMs: room.settings.turnSeconds * 1000 },
        });
        room.game = started.state;
        room.phase = 'playing';
        events.push(...started.events);
        return;
      }

      case 'play': {
        if (room.phase !== 'playing' || !room.game) throw new ApiError('not_playing');
        if (room.game.players[seat]?.auto) throw new ApiError('not_allowed');
        try {
          const step = applyAction(room.game, seat, command.action, now);
          room.game = step.state;
          events.push(...step.events);
        } catch (error) {
          if (error instanceof EngineError) throw new ApiError(error.code);
          throw error;
        }
        if (room.game.status === 'over') room.phase = 'finished';
        return;
      }

      case 'auto': {
        if (room.phase !== 'playing' || !room.game) throw new ApiError('not_playing');
        const target = room.seats[command.seat];
        if (!target || target.bot || target.left) throw new ApiError('not_allowed');
        const game = room.game;
        if (command.on) {
          // The host may hand a seat to the computer once its player is away or holding things up.
          requireHost();
          if (command.seat === seat) throw new ApiError('not_allowed');
          const slow =
            game.status === 'playing' &&
            game.round.turn === command.seat &&
            now - game.round.turnStartedAt > SLOW_TURN_MS;
          if (!target.away && game.players[command.seat].missed < 1 && !slow) {
            throw new ApiError('not_allowed');
          }
        } else if (command.seat !== seat) {
          // Only the player can take the seat back.
          throw new ApiError('not_allowed');
        }
        const step = setAuto(game, command.seat, command.on, now);
        room.game = step.state;
        events.push(...step.events);
        if (room.game.status === 'over') room.phase = 'finished';
        return;
      }

      case 'rematch': {
        requireHost();
        if (room.phase !== 'finished') throw new ApiError('not_finished');
        room.phase = 'lobby';
        room.game = null;
        for (let i = room.seats.length - 1; i >= 0; i--) {
          if (room.seats[i].left) this.removeSeat(room, i);
        }
        return;
      }

      case 'leave': {
        if (room.phase === 'lobby') {
          this.removeSeat(room, seat);
        } else {
          const leaving = room.seats[seat];
          leaving.left = true;
          leaving.tokenHash = '';
          leaving.conns = [];
          leaving.away = false;
          if (room.game && room.phase === 'playing') {
            const step = setAuto(room.game, seat, true, now);
            room.game = step.state;
            events.push(...step.events);
            if (room.game.status === 'over') room.phase = 'finished';
          }
          if (room.host === seat) {
            const next = room.seats.findIndex((s) => !s.bot && !s.left);
            if (next >= 0) room.host = next;
          }
        }
        if (!room.seats.some((s) => !s.bot && !s.left)) change.remove = true;
        return;
      }

      default:
        throw new ApiError('bad_request');
    }
  }

  /** Removes a seat in the lobby and keeps the host pointing at the same person. */
  private removeSeat(room: RoomDoc, index: number): void {
    const wasHost = room.host === index;
    room.seats.splice(index, 1);
    if (room.host > index) room.host--;
    if (wasHost) {
      const next = room.seats.findIndex((s) => !s.bot && !s.left);
      room.host = next >= 0 ? next : 0;
    }
  }
}
