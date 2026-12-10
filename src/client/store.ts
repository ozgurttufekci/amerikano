/**
 * The table this browser is sitting at: the latest snapshot from the server,
 * the connection state, and the short-lived things around it (reactions,
 * messages, the activity log).
 */

import { create } from 'zustand';
import type { Action, CardId, GameEvent } from '../engine';
import type { Command, Reaction, Snapshot } from '../protocol';
import { ApiFault, sendCommand, type FaultCode } from './api';
import { cardText } from './game/cardText';
import { tNow, type Key, type Params } from './i18n';
import { forgetSession, touchSession } from './sessions';
import { play, type SoundName } from './sound';
import { looksStuck } from './stall';
import { openStream, type StreamEnd, type StreamStatus } from './stream';

export interface LogEntry {
  id: number;
  key: Key;
  params?: Params;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'error' | 'info';
}

export interface LiveReaction extends Reaction {
  id: number;
}

interface TableState {
  code: string | null;
  token: string | null;
  snapshot: Snapshot | null;
  conn: StreamStatus | 'idle';
  ended: StreamEnd | null;
  /** Server clock minus this device's clock, in milliseconds. */
  offset: number;
  /** A command is on its way to the server. */
  busy: boolean;
  /** The card under the top of the discard pile, when this browser saw it being covered. */
  under: CardId | null;
  log: LogEntry[];
  reactions: LiveReaction[];
  toasts: Toast[];
}

const EMPTY: TableState = {
  code: null,
  token: null,
  snapshot: null,
  conn: 'idle',
  ended: null,
  offset: 0,
  busy: false,
  under: null,
  log: [],
  reactions: [],
  toasts: [],
};

const MAX_LOG = 60;
const REACTION_MS = 2_600;
const TOAST_MS = 3_800;

export const useTable = create<TableState>(() => ({ ...EMPTY }));

/** How often the table is checked for having got stuck, and the least time between two cures. */
const WATCH_EVERY_MS = 2_000;
const RECONNECT_GAP_MS = 20_000;

let closeStream: (() => void) | null = null;
let watcher: ReturnType<typeof setInterval> | null = null;
let nextId = 1;
let offsetKnown = false;
/** When the last change arrived, and when the connection was last replaced, by this device's clock. */
let changedAt = 0;
let replacedAt = 0;

/** The server's clock, as closely as this device can tell. */
export function serverNow(): number {
  return Date.now() + useTable.getState().offset;
}

export function toast(text: string, kind: Toast['kind'] = 'info'): void {
  const id = nextId++;
  useTable.setState((state) => ({ toasts: [...state.toasts.slice(-2), { id, text, kind }] }));
  setTimeout(() => {
    useTable.setState((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
  }, TOAST_MS);
}

export function toastError(error: unknown): void {
  const code = error instanceof ApiFault ? error.code : 'server_error';
  toast(tNow(`error.${code}` as Key), 'error');
  play('error');
}

function addReaction(reaction: Reaction): void {
  const id = nextId++;
  useTable.setState((state) => ({
    reactions: [...state.reactions.slice(-11), { ...reaction, id }],
  }));
  setTimeout(() => {
    useTable.setState((state) => ({
      reactions: state.reactions.filter((item) => item.id !== id),
    }));
  }, REACTION_MS);
}

function describe(event: GameEvent, snapshot: Snapshot): Omit<LogEntry, 'id'> | null {
  const you = snapshot.you;
  const who = (seat: number): { name: string; mine: boolean } => ({
    name: snapshot.seats[seat]?.name ?? '?',
    mine: seat === you,
  });
  const pick = (base: string, seat: number, params: Params = {}): Omit<LogEntry, 'id'> => {
    const { name, mine } = who(seat);
    return { key: (mine ? `${base}.you` : base) as Key, params: { name, ...params } };
  };
  switch (event.t) {
    case 'deal':
      return pick('log.deal', event.starter, { n: event.round });
    case 'draw':
      if (event.from === 'discard') {
        return pick('log.drawDiscard', event.seat, {
          card: event.card ? cardText(event.card) : '',
        });
      }
      return pick('log.drawStock', event.seat, { card: event.card ? cardText(event.card) : '' });
    case 'steal':
      return pick('log.steal', event.seat, {
        card: cardText(event.card),
        penalty: event.penalty ? cardText(event.penalty) : '–',
      });
    case 'open':
      return pick('log.open', event.seat);
    case 'meld':
      return pick('log.meld', event.seat);
    case 'layoff':
      return pick('log.layoff', event.seat);
    case 'swap':
      return pick('log.swap', event.seat, { card: cardText(event.card) });
    case 'discard':
      return pick('log.discard', event.seat, { card: cardText(event.card) });
    case 'timeout':
      return pick('log.timeout', event.seat);
    case 'reshuffle':
      return { key: 'log.reshuffle' };
    case 'roundEnd':
      return event.winner === null
        ? { key: 'log.roundEnd.none' }
        : pick('log.roundEnd', event.winner);
    case 'gameOver':
      return { key: 'log.gameOver' };
  }
}

function soundFor(events: readonly GameEvent[], snapshot: Snapshot): SoundName | null {
  const you = snapshot.you;
  let best: SoundName | null = null;
  let rank = 0;
  const consider = (name: SoundName, weight: number): void => {
    if (weight > rank) {
      best = name;
      rank = weight;
    }
  };
  for (const event of events) {
    switch (event.t) {
      case 'gameOver': {
        const totals = snapshot.game?.totals ?? [];
        consider(totals[you] === Math.min(...totals) ? 'win' : 'lose', 6);
        break;
      }
      case 'roundEnd':
        consider(event.winner === you ? 'win' : 'lose', 5);
        break;
      case 'deal':
        consider('deal', 4);
        break;
      case 'steal':
        consider('steal', 3);
        break;
      case 'open':
      case 'meld':
      case 'layoff':
      case 'swap':
        consider('meld', 2);
        break;
      case 'draw':
      case 'discard':
        consider('card', 1);
        break;
      default:
        break;
    }
  }
  return best;
}

/** The card that the new top of the discard pile was put on, if that is known. */
function underCard(
  previous: Snapshot | null,
  next: Snapshot,
  current: CardId | null,
): CardId | null {
  const before = previous?.game;
  const after = next.game;
  if (!before || !after || before.roundNo !== after.roundNo || after.status !== 'playing') {
    return null;
  }
  if (after.discardCount === before.discardCount + 1) return before.discardTop;
  if (after.discardCount === before.discardCount && after.discardTop === before.discardTop) {
    return current;
  }
  return null;
}

function isMyDraw(snapshot: Snapshot | null): boolean {
  const game = snapshot?.game;
  return (
    !!game && game.status === 'playing' && game.turn === snapshot!.you && game.phase === 'draw'
  );
}

/** Takes a snapshot from the stream or from a command response; older ones are ignored. */
export function applySnapshot(snapshot: Snapshot): void {
  const state = useTable.getState();
  if (state.code !== snapshot.code) return;

  // The estimate is low by the network delay, so the highest one seen is the best.
  const sample = snapshot.now - Date.now();
  const offset = offsetKnown ? Math.max(state.offset, sample) : sample;
  offsetKnown = true;

  const previous = state.snapshot;
  if (previous && snapshot.version <= previous.version) {
    if (offset !== state.offset) useTable.setState({ offset });
    return;
  }

  // Events describe the step from the previous version only.
  const contiguous = previous !== null && snapshot.version === previous.version + 1;
  const events = contiguous || previous === null ? snapshot.events : [];
  const entries: LogEntry[] = [];
  for (const event of events) {
    const entry = describe(event, snapshot);
    if (entry) entries.push({ ...entry, id: nextId++ });
  }

  changedAt = Date.now();
  useTable.setState({
    snapshot: contiguous || previous === null ? snapshot : { ...snapshot, events: [] },
    offset,
    under: contiguous ? underCard(previous, snapshot, state.under) : null,
    log: entries.length > 0 ? [...state.log, ...entries].slice(-MAX_LOG) : state.log,
  });

  if (previous !== null) {
    const sound = soundFor(events, snapshot);
    if (sound) play(sound);
    if (isMyDraw(snapshot) && !isMyDraw(previous) && sound !== 'win' && sound !== 'lose') {
      setTimeout(() => play('turn'), sound ? 260 : 0);
      if (document.hidden === false) navigator.vibrate?.(30);
    }
  }
}

/** Opens the live connection to a table, in place of the one that was open. */
function connect(code: string, token: string): void {
  closeStream?.();
  // Each connection measures the clock difference afresh, in case this device's clock was changed.
  offsetKnown = false;
  closeStream = openStream(code, token, {
    onSnapshot: applySnapshot,
    onReaction: addReaction,
    onStatus: (conn) => {
      if (useTable.getState().conn === conn) return;
      useTable.setState({ conn });
      if (conn === 'open') touchSession(code);
    },
    onEnd: (ended) => {
      forgetSession(code);
      closeStream = null;
      useTable.setState({ ended, conn: 'idle' });
    },
  });
}

/** Replaces the connection when the table has stopped moving although the server owes a move. */
function watch(): void {
  const { code, token, snapshot, conn } = useTable.getState();
  if (!code || !token || !snapshot || conn !== 'open' || document.hidden) return;
  const now = Date.now();
  if (now - replacedAt < RECONNECT_GAP_MS) return;
  if (!looksStuck(snapshot, serverNow(), now - changedAt)) return;
  replacedAt = now;
  connect(code, token);
}

/** Sits down at a table: opens the live connection and keeps it open. */
export function enterTable(code: string, token: string, initial: Snapshot | null = null): void {
  closeStream?.();
  closeStream = null;
  offsetKnown = false;
  useTable.setState({ ...EMPTY, code, token, conn: 'connecting' });
  changedAt = Date.now();
  replacedAt = 0;
  if (initial) applySnapshot(initial);
  connect(code, token);
  if (watcher) clearInterval(watcher);
  watcher = setInterval(watch, WATCH_EVERY_MS);
}

/** Closes the connection without giving up the seat. */
export function exitTable(): void {
  if (watcher) clearInterval(watcher);
  watcher = null;
  closeStream?.();
  closeStream = null;
  useTable.setState({ ...EMPTY });
}

/**
 * Sends a command. Problems are shown to the player, except those that
 * `ignore` accepts; the result says whether the command worked.
 */
export async function send(
  command: Command,
  ignore?: (code: FaultCode) => boolean,
): Promise<boolean> {
  const { code, token } = useTable.getState();
  if (!code || !token) return false;
  // Reactions and steal answers must not wait for, or hold up, a move.
  const aside =
    command.op === 'react' || (command.op === 'play' && command.action.type === 'steal');
  if (!aside) {
    if (useTable.getState().busy) return false;
    useTable.setState({ busy: true });
  }
  try {
    const snapshot = await sendCommand(code, token, command);
    if (snapshot && command.op !== 'react') applySnapshot(snapshot);
    return true;
  } catch (error) {
    const fault: FaultCode = error instanceof ApiFault ? error.code : 'server_error';
    if (!ignore?.(fault)) toastError(error);
    return false;
  } finally {
    if (!aside) useTable.setState({ busy: false });
  }
}

export function playAction(action: Action): Promise<boolean> {
  return send({ op: 'play', action });
}

/** Sends an emoji; sending them too quickly is silently ignored. */
export function react(emoji: string): Promise<boolean> {
  return send({ op: 'react', emoji }, (code) => code === 'too_many_requests');
}

/**
 * Answers a steal offer. The offer can lapse while the player is deciding;
 * that only matters to someone who wanted the card.
 */
export function answerSteal(want: boolean): Promise<boolean> {
  return send(
    { op: 'play', action: { type: 'steal', want } },
    (code) => !want && (code === 'no_steal_offer' || code === 'not_eligible'),
  );
}

/** Gives up the seat for good. */
export async function leaveForGood(): Promise<boolean> {
  const { code } = useTable.getState();
  if (!code) return false;
  const ok = await send({ op: 'leave' });
  if (ok) {
    forgetSession(code);
    exitTable();
  }
  return ok;
}

declare global {
  interface Window {
    /** For end-to-end tests and debugging: the state this page is showing. */
    __amk?: { table: () => TableState };
  }
}

if (typeof window !== 'undefined') window.__amk = { table: () => useTable.getState() };
