/** What this browser remembers: the seat token for each table, and preferences. */

export interface Session {
  token: string;
  name: string;
  at: number;
}

const SESSIONS = 'amk.sessions';
/**
 * A seat is forgotten when it has not been used for this long. This only
 * keeps the list short: whether a seat is still good is for the server to
 * say, because a table lives for as long as anyone keeps playing at it.
 */
const MAX_IDLE_MS = 30 * 24 * 60 * 60 * 1000;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or a full disk: carry on without remembering.
  }
}

/** The seats this browser holds, by table code. */
export function allSessions(): Record<string, Session> {
  const all = read<Record<string, Session>>(SESSIONS, {});
  const now = Date.now();
  const fresh: Record<string, Session> = {};
  for (const [code, session] of Object.entries(all)) {
    if (session && typeof session.token === 'string' && now - session.at < MAX_IDLE_MS) {
      fresh[code] = session;
    }
  }
  return fresh;
}

export function getSession(code: string): Session | null {
  return allSessions()[code] ?? null;
}

export function saveSession(code: string, token: string, name: string): void {
  const all = allSessions();
  all[code] = { token, name, at: Date.now() };
  write(SESSIONS, all);
}

/** Notes that a seat is in use, so that it is kept. */
export function touchSession(code: string): void {
  const all = allSessions();
  if (!all[code]) return;
  all[code] = { ...all[code], at: Date.now() };
  write(SESSIONS, all);
}

export function forgetSession(code: string): void {
  const all = allSessions();
  delete all[code];
  write(SESSIONS, all);
}

export function getPref<T>(key: string, fallback: T): T {
  return read(`amk.${key}`, fallback);
}

export function setPref(key: string, value: unknown): void {
  write(`amk.${key}`, value);
}
