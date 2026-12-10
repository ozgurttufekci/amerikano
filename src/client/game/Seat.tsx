/** Another player at the table: who they are, how many cards they hold, and whether it is their turn. */

import type { PlayerPublic } from '../../engine';
import type { SeatView } from '../../protocol';
import { Avatar } from '../components/Avatar';
import { BotIcon, CheckIcon } from '../components/icons';
import { useT } from '../i18n';
import { useTable } from '../store';
import { countCards } from './cardText';
import { secondsLeft, useNow } from './useNow';

const RING = 2 * Math.PI * 21;

/** A ring around the avatar of the player to move; it empties as their time runs out. */
export function TurnRing({ deadline, turnMs }: { deadline: number | null; turnMs: number }) {
  const timed = deadline !== null && turnMs > 0;
  const now = useNow(timed);
  const left = timed ? Math.max(0, Math.min(1, (deadline - now) / turnMs)) : 1;
  const urgent = timed && deadline - now < 10_000;
  return (
    <svg className={`ring ${urgent ? 'urgent' : ''}`} viewBox="0 0 48 48" aria-hidden="true">
      <circle className="ring-track" cx="24" cy="24" r="21" />
      <circle
        className="ring-fill"
        cx="24"
        cy="24"
        r="21"
        strokeDasharray={RING}
        strokeDashoffset={RING * (1 - left)}
      />
    </svg>
  );
}

/** Emoji that players send float up from their seat. */
export function SeatReactions({ seat }: { seat: number }) {
  const reactions = useTable((state) => state.reactions);
  return (
    <>
      {reactions
        .filter((reaction) => reaction.seat === seat)
        .map((reaction) => (
          <span key={reaction.id} className="reaction" aria-hidden="true">
            {reaction.emoji}
          </span>
        ))}
    </>
  );
}

interface SeatProps {
  seat: number;
  view: SeatView;
  player: PlayerPublic;
  total: number;
  turn: boolean;
  deadline: number | null;
  turnMs: number;
  /** Whether the round is in play; otherwise nobody is "to move". */
  live: boolean;
}

export function Seat({ seat, view, player, total, turn, deadline, turnMs, live }: SeatProps) {
  const t = useT();
  const now = useNow(turn && live && deadline !== null, 500);
  const seconds = turn && live && deadline !== null ? secondsLeft(deadline, now) : null;
  const tag = view.left
    ? t('seat.left')
    : player.auto
      ? t('seat.auto')
      : view.away && !view.bot
        ? t('seat.away')
        : null;

  return (
    <div
      className={`seat ${turn && live ? 'turn' : ''} ${view.away || view.left ? 'absent' : ''}`}
      data-testid={`seat-${seat}`}
      data-turn={turn && live ? 'true' : undefined}
    >
      <div className="seat-face" data-anchor={`seat-${seat}`}>
        <Avatar name={view.name} seat={seat} />
        {turn && live ? <TurnRing deadline={deadline} turnMs={turnMs} /> : null}
        {player.opened ? (
          <span className="seat-opened" title={t('seat.opened')}>
            <CheckIcon />
          </span>
        ) : null}
        <span className="seat-count" aria-hidden="true">
          {player.handCount}
        </span>
        <SeatReactions seat={seat} />
      </div>
      <div className="seat-name">
        {view.bot ? <BotIcon /> : null}
        <span>{view.name}</span>
      </div>
      <div className="seat-meta">
        {tag ? (
          <span className="badge warn">{tag}</span>
        ) : (
          <span className="seat-total">{total}</span>
        )}
        {seconds !== null && seconds <= 20 ? <span className="seat-clock">{seconds}</span> : null}
      </div>
      <span className="sr-only">
        {countCards(player.handCount, t)}
        {player.opened ? `, ${t('seat.opened')}` : ''}
        {turn && live ? `, ${t('seat.turn')}` : ''}
      </span>
    </div>
  );
}
