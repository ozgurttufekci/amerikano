/**
 * Seeded random numbers (sfc32). The state lives in the game so that a game
 * is reproducible from its seed. Not cryptographic.
 */

export type RngState = [number, number, number, number];

export function nextU32(s: RngState): number {
  const t = (((s[0] + s[1]) | 0) + s[3]) | 0;
  s[3] = (s[3] + 1) | 0;
  s[0] = s[1] ^ (s[1] >>> 9);
  s[1] = (s[2] + (s[2] << 3)) | 0;
  s[2] = (s[2] << 21) | (s[2] >>> 11);
  s[2] = (s[2] + t) | 0;
  return t >>> 0;
}

/** Builds a generator state from up to four 32-bit words (or a single number). */
export function seedRng(seed: number | readonly number[]): RngState {
  const words = typeof seed === 'number' ? [seed] : seed;
  const s: RngState = [
    (words[0] ?? 0) | 0,
    (words[1] ?? 0x9e3779b9) | 0,
    (words[2] ?? 0x243f6a88) | 0,
    (words[3] ?? 1) | 0,
  ];
  for (let i = 0; i < 16; i++) nextU32(s);
  return s;
}

/** Uniform integer in [0, n). */
export function nextInt(s: RngState, n: number): number {
  if (n <= 1) return 0;
  const limit = 0x100000000 - (0x100000000 % n);
  let x = nextU32(s);
  while (x >= limit) x = nextU32(s);
  return x % n;
}

/** Fisher-Yates shuffle, in place. */
export function shuffle<T>(items: T[], s: RngState): void {
  for (let i = items.length - 1; i > 0; i--) {
    const j = nextInt(s, i + 1);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
}
