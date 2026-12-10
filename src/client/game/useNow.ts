import { useEffect, useState } from 'react';
import { serverNow } from '../store';

/** The server's time, refreshed a few times a second while `active`. */
export function useNow(active = true, everyMs = 250): number {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    if (!active) return;
    setNow(serverNow());
    const timer = setInterval(() => setNow(serverNow()), everyMs);
    return () => clearInterval(timer);
  }, [active, everyMs]);
  return now;
}

export function secondsLeft(until: number, now: number): number {
  return Math.max(0, Math.ceil((until - now) / 1000));
}

/** True once `value` has been true for `ms` without a break. Hides brief flickers. */
export function useSettled(value: boolean, ms: number): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!value) {
      setSettled(false);
      return;
    }
    const timer = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return value && settled;
}

interface WakeLock {
  release(): Promise<void>;
}

/**
 * Keeps the screen on while `active`, where the browser allows it, so that
 * a phone does not lock (and drop out of the game) while its owner waits
 * for the others to play.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    const api = (
      navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLock> } }
    ).wakeLock;
    if (!active || !api) return;
    let lock: WakeLock | null = null;
    let cancelled = false;
    const acquire = (): void => {
      if (document.hidden) return;
      api
        .request('screen')
        .then((granted) => {
          if (cancelled) void granted.release();
          else lock = granted;
        })
        .catch(() => undefined);
    };
    // The browser drops the lock whenever the page is hidden.
    document.addEventListener('visibilitychange', acquire);
    acquire();
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}

/** Shows `title` in the browser tab while mounted with a non-empty value. */
export function useTabTitle(title: string): void {
  useEffect(() => {
    if (!title) return;
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);
}
