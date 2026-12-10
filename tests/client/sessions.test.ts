import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  allSessions,
  forgetSession,
  getPref,
  getSession,
  saveSession,
  setPref,
  touchSession,
} from '../../src/client/sessions';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  });
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-03-01T20:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('seats remembered by the browser', () => {
  it('keeps the token of each table', () => {
    expect(getSession('BCDF')).toBeNull();
    saveSession('BCDF', 'token-1', 'Ada');
    saveSession('GHJK', 'token-2', 'Ada');
    expect(getSession('BCDF')).toMatchObject({ token: 'token-1', name: 'Ada' });
    expect(Object.keys(allSessions()).sort()).toEqual(['BCDF', 'GHJK']);
    forgetSession('BCDF');
    expect(getSession('BCDF')).toBeNull();
    expect(getSession('GHJK')?.token).toBe('token-2');
  });

  it('still has the seat the next evening', () => {
    // A table lives for a day after its last move, so a game that was
    // played until late can be picked up again more than a day after joining.
    saveSession('BCDF', 'token-1', 'Ada');
    vi.advanceTimersByTime(24 * HOUR + 30 * 60 * 1000);
    expect(getSession('BCDF')?.token).toBe('token-1');
  });

  it('keeps a seat for as long as it is used and forgets one that is not', () => {
    saveSession('BCDF', 'used', 'Ada');
    saveSession('GHJK', 'idle', 'Ada');
    for (let week = 0; week < 6; week++) {
      vi.advanceTimersByTime(7 * DAY);
      touchSession('BCDF');
    }
    expect(getSession('BCDF')?.token).toBe('used');
    expect(getSession('GHJK')).toBeNull();
    // Using a seat that is not there does not create one.
    touchSession('GHJK');
    expect(getSession('GHJK')).toBeNull();
  });

  it('survives storage that is broken or unavailable', () => {
    localStorage.setItem('amk.sessions', '{not json');
    expect(allSessions()).toEqual({});
    localStorage.setItem('amk.sessions', JSON.stringify({ BCDF: null, GHJK: { token: 5 } }));
    expect(allSessions()).toEqual({});
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    });
    expect(() => saveSession('BCDF', 't', 'Ada')).not.toThrow();
    expect(getSession('BCDF')).toBeNull();
    expect(getPref('sound', true)).toBe(true);
    expect(() => setPref('sound', false)).not.toThrow();
  });
});
