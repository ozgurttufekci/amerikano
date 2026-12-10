/** Notices a table that has stopped moving although the server should be doing something. */

import type { Snapshot } from '../protocol';

/** How long after an automatic step was due the table counts as stuck. */
export const OVERDUE_MS = 8_000;
/** How long a computer player may go without doing anything before the table counts as stuck. */
export const BOT_QUIET_MS = 12_000;

/**
 * Whether the table looks stuck: something the server does on its own
 * (ending a turn whose time is up, settling a steal, starting the next
 * round, playing for a computer player) is well overdue.
 *
 * A healthy server is never this late, so this means that a change was
 * missed or that the server's timers have stopped. A fresh connection cures
 * both: it makes the server catch up and brings the current state.
 *
 * @param now      the server's clock
 * @param quietFor how long ago the last change arrived
 */
export function looksStuck(snapshot: Snapshot, now: number, quietFor: number): boolean {
  const game = snapshot.game;
  if (snapshot.phase !== 'playing' || !game) return false;
  if (game.status === 'roundEnd') {
    return game.nextRoundAt !== null && now - game.nextRoundAt > OVERDUE_MS;
  }
  if (game.status !== 'playing') return false;
  if (game.steal && game.steal.settleAt !== null && now - game.steal.settleAt > OVERDUE_MS) {
    return true;
  }
  if (game.turnDeadline !== null && now - game.turnDeadline > OVERDUE_MS) return true;
  const mover = game.players[game.turn];
  return Boolean(mover && (mover.bot || mover.auto)) && quietFor > BOT_QUIET_MS;
}
