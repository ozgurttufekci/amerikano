/**
 * The 13 round contracts. A player's first meld in a round must be exactly
 * the contract. Round 13 has none: it is won by melding the whole hand in
 * one turn ("finish from hand").
 */

import type { MeldSpec } from './melds';

export const FIRST_ROUND = 1;
export const LAST_ROUND = 13;

export interface Requirement {
  kind: 'set' | 'run';
  size: number;
}

const set = (size: number): Requirement => ({ kind: 'set', size });
const run = (size: number): Requirement => ({ kind: 'run', size });

const CONTRACTS: readonly (readonly Requirement[])[] = [
  [set(3)],
  [run(3)],
  [set(3), run(3)],
  [set(3), set(3)],
  [run(3), run(3)],
  [set(4)],
  [run(4)],
  [set(4), run(4)],
  [set(4), set(4)],
  [run(4), run(4)],
  [run(5)],
  [run(5), run(5)],
];

export function isFinishRound(round: number): boolean {
  return round === LAST_ROUND;
}

/** The melds needed to open in a round. Empty for the finish-from-hand round. */
export function contractFor(round: number): readonly Requirement[] {
  return CONTRACTS[round - 1] ?? [];
}

/** Cards needed to open in a round (0 for the finish-from-hand round). */
export function contractSize(round: number): number {
  return contractFor(round).reduce((sum, req) => sum + req.size, 0);
}

/** True when the melds are exactly the contract: same kinds and sizes, in any order. */
export function matchesContract(melds: readonly MeldSpec[], reqs: readonly Requirement[]): boolean {
  if (melds.length !== reqs.length) return false;
  const key = (kind: string, size: number) => `${kind}${size}`;
  const want = reqs.map((req) => key(req.kind, req.size)).sort();
  const got = melds.map((meld) => key(meld.kind, meld.cards.length)).sort();
  return want.every((k, i) => k === got[i]);
}
