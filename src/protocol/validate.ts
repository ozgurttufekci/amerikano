/**
 * Runtime checks for what the browser sends. The engine validates game
 * actions itself; this covers the room-level commands and shapes.
 */

import {
  CODE_LENGTH,
  MAX_NAME_LENGTH,
  MAX_SEATS,
  REACTIONS,
  TURN_SECONDS,
  type Command,
  type RoomSettings,
  type TurnSeconds,
} from './types';

/** Letters used in table codes: consonants only, so codes never spell words. */
export const CODE_ALPHABET = 'BCDFGHJKMNPQRSTVWXZ';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Normalises a table code typed by a person, or returns null. */
export function parseCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  if (code.length !== CODE_LENGTH) return null;
  for (const letter of code) if (!CODE_ALPHABET.includes(letter)) return null;
  return code;
}

/** Trims a display name and removes control characters, or returns null if nothing is left. */
export function parseName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = Array.from(value.normalize('NFC'))
    .filter((ch) => {
      const code = ch.codePointAt(0)!;
      return code >= 32 && code !== 127 && !(code >= 0x200b && code <= 0x200f) && code !== 0xfeff;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  const name = Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join('').trim();
  return name.length > 0 ? name : null;
}

export function parseSettings(value: unknown): Partial<RoomSettings> | null {
  if (!isObject(value)) return null;
  const out: Partial<RoomSettings> = {};
  if (value.startingRound !== undefined) {
    const round = value.startingRound;
    if (typeof round !== 'number' || !Number.isInteger(round) || round < 1 || round > 13)
      return null;
    out.startingRound = round;
  }
  if (value.turnSeconds !== undefined) {
    if (!TURN_SECONDS.includes(value.turnSeconds as TurnSeconds)) return null;
    out.turnSeconds = value.turnSeconds as TurnSeconds;
  }
  return out;
}

const isSeat = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < MAX_SEATS;

export function parseCommand(value: unknown): Command | null {
  if (!isObject(value)) return null;
  switch (value.op) {
    case 'leave':
    case 'addBot':
    case 'start':
    case 'rematch':
      return { op: value.op };
    case 'settings': {
      const settings = parseSettings(value.settings);
      return settings ? { op: 'settings', settings } : null;
    }
    case 'removeSeat':
      return isSeat(value.seat) ? { op: 'removeSeat', seat: value.seat } : null;
    case 'auto':
      return isSeat(value.seat) && typeof value.on === 'boolean'
        ? { op: 'auto', seat: value.seat, on: value.on }
        : null;
    case 'react':
      return (REACTIONS as readonly unknown[]).includes(value.emoji)
        ? { op: 'react', emoji: value.emoji as string }
        : null;
    case 'play':
      // The engine checks the action in full.
      return isObject(value.action) && typeof value.action.type === 'string'
        ? ({ op: 'play', action: value.action } as unknown as Command)
        : null;
    default:
      return null;
  }
}
