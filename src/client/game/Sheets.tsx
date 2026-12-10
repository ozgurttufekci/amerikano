/** The dialogs of the table: choices, the score sheet, the end of a round and of the game, the menu. */

import { useState } from 'react';
import {
  LAST_ROUND,
  isJoker,
  type Action,
  type CardId,
  type MeldSpec,
  type PlayerView,
} from '../../engine';
import type { Snapshot } from '../../protocol';
import { Avatar } from '../components/Avatar';
import { CardFace } from '../components/Card';
import { CheckIcon } from '../components/icons';
import { Modal } from '../components/Modal';
import { LanguageSwitch, SoundToggle } from '../components/PrefsBar';
import { RulesModal } from '../components/Rules';
import { translate, useT } from '../i18n';
import { usePrefs } from '../prefs';
import { navigate } from '../router';
import { leaveForGood, send, useTable } from '../store';
import { contractText, countPoints } from './cardText';
import { sortHand } from './handOrder';
import { cellOf } from './moves';
import { secondsLeft, useNow } from './useNow';

// ------------------------------------------------------------------ choices

export type Choice =
  | { kind: 'open'; options: MeldSpec[][] }
  | { kind: 'meld'; options: MeldSpec[] }
  | { kind: 'layoff'; meldId: string; cards: CardId[]; options: MeldSpec[] }
  | { kind: 'target'; meldId: string; card: CardId };

function SpecRow({ spec }: { spec: MeldSpec }) {
  return (
    <span className="spec-row">
      {spec.cards.map((id, index) => (
        <CardFace key={id} id={id} standsFor={isJoker(id) ? cellOf(spec, index) : null} />
      ))}
    </span>
  );
}

interface ChoiceDialogProps {
  choice: Choice;
  onPick: (action: Action) => void;
  onClose: () => void;
}

/** Asks the player which of several readings of their cards they mean. */
export function ChoiceDialog({ choice, onPick, onClose }: ChoiceDialogProps) {
  const t = useT();
  const title = t(`choose.${choice.kind}`);
  return (
    <Modal title={title} onClose={onClose} testId="choice">
      <div className="choices">
        {choice.kind === 'open'
          ? choice.options.map((melds, index) => (
              <button
                key={index}
                type="button"
                className="choice"
                onClick={() => onPick({ type: 'open', melds })}
                data-testid={`choice-${index}`}
              >
                {melds.map((spec, i) => (
                  <SpecRow key={i} spec={spec} />
                ))}
              </button>
            ))
          : null}
        {choice.kind === 'meld'
          ? choice.options.map((meld, index) => (
              <button
                key={index}
                type="button"
                className="choice"
                onClick={() => onPick({ type: 'meld', meld })}
                data-testid={`choice-${index}`}
              >
                <span className="choice-label">
                  {t(meld.kind === 'set' ? 'meld.set' : 'meld.run')}
                </span>
                <SpecRow spec={meld} />
              </button>
            ))
          : null}
        {choice.kind === 'layoff'
          ? choice.options.map((meld, index) => (
              <button
                key={index}
                type="button"
                className="choice"
                onClick={() =>
                  onPick({
                    type: 'layoff',
                    meldId: choice.meldId,
                    cards: choice.cards,
                    ...(meld.kind === 'run' ? { lo: meld.lo } : {}),
                  })
                }
                data-testid={`choice-${index}`}
              >
                <SpecRow spec={meld} />
              </button>
            ))
          : null}
        {choice.kind === 'target' ? (
          <>
            <button
              type="button"
              className="btn block"
              onClick={() =>
                onPick({ type: 'layoff', meldId: choice.meldId, cards: [choice.card] })
              }
              data-testid="choice-0"
            >
              {t('choose.target.layoff')}
            </button>
            <button
              type="button"
              className="btn block"
              onClick={() => onPick({ type: 'swap', meldId: choice.meldId, card: choice.card })}
              data-testid="choice-1"
            >
              {t('choose.target.swap')}
            </button>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

// -------------------------------------------------------------- score sheet

const ROUNDS = Array.from({ length: LAST_ROUND }, (_, i) => i + 1);

export function ScoreTable({ snapshot, game }: { snapshot: Snapshot; game: PlayerView }) {
  const t = useT();
  const best = Math.min(...game.totals);
  const anyPlayed = game.scores.some((row) => row !== null);
  return (
    <div className="score-wrap">
      <table className="scores" data-testid="scores">
        <thead>
          <tr>
            <th scope="col">{t('scores.round')}</th>
            {snapshot.seats.map((seat, index) => (
              <th key={index} scope="col" className={index === snapshot.you ? 'mine' : ''}>
                <Avatar name={seat.name} seat={index} />
                <span className="score-name">{seat.name}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROUNDS.map((round) => {
            const row = game.scores[round - 1];
            const current = round === game.roundNo && game.status !== 'over';
            return (
              <tr
                key={round}
                className={`${row ? 'played' : ''} ${current ? 'current' : ''} ${round < game.firstRound ? 'skipped' : ''}`}
              >
                <th scope="row">
                  <span className="score-no">{round}</span>
                  <span className="score-contract">{contractText(round, t)}</span>
                </th>
                {snapshot.seats.map((_, index) => (
                  <td key={index} className={row && row[index] === 0 ? 'out' : ''}>
                    {row ? row[index] : ''}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{t('scores.total')}</th>
            {game.totals.map((total, index) => (
              <td key={index} className={anyPlayed && total === best ? 'best' : ''}>
                {total}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function ScoreSheet({
  snapshot,
  game,
  onClose,
}: {
  snapshot: Snapshot;
  game: PlayerView;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t('scores.title')} onClose={onClose} wide testId="score-sheet">
      <ScoreTable snapshot={snapshot} game={game} />
      <p className="muted small center" style={{ marginTop: 12 }}>
        {t('scores.lowest')}
      </p>
    </Modal>
  );
}

// ---------------------------------------------------------------- round end

export function RoundSummary({
  snapshot,
  game,
  onClose,
}: {
  snapshot: Snapshot;
  game: PlayerView;
  onClose: () => void;
}) {
  const t = useT();
  const busy = useTable((state) => state.busy);
  const now = useNow(game.nextRoundAt !== null, 500);
  const last = game.last;
  if (!last) return null;

  const you = snapshot.you;
  const nameOf = (seat: number): string => snapshot.seats[seat]?.name ?? '';
  const title =
    last.winner === null
      ? t('summary.title.none')
      : last.winner === you
        ? t('summary.title.you')
        : t('summary.title.winner', { name: nameOf(last.winner) });
  const nextRound = last.no + 1;
  const nextStarter = (game.starter + 1) % snapshot.seats.length;
  const seconds = game.nextRoundAt !== null ? secondsLeft(game.nextRoundAt, now) : null;
  const ready = game.ready[you] ?? false;

  const footer = (
    <>
      {nextRound <= LAST_ROUND ? (
        <p className="muted small">
          {t('summary.next', { n: nextRound, contract: contractText(nextRound, t) })}{' '}
          {t('summary.starter', { name: nameOf(nextStarter) })}
        </p>
      ) : null}
      {ready ? (
        <p className="muted center" role="status">
          {t('summary.readyWait', { s: seconds ?? '' })}
        </p>
      ) : (
        <button
          type="button"
          className="btn primary block"
          disabled={busy}
          onClick={() => void send({ op: 'play', action: { type: 'ready' } })}
          data-testid="ready"
        >
          {t('summary.ready')}
          {seconds !== null ? <span className="btn-count">{seconds}</span> : null}
        </button>
      )}
    </>
  );

  return (
    <Modal title={title} onClose={onClose} footer={footer} testId="summary">
      <div className="stack">
        <p className="eyebrow">
          {t('summary.round', { n: last.no, contract: contractText(last.no, t) })}
        </p>
        {last.winner === null ? <p className="muted">{t('summary.none.body')}</p> : null}
        {last.jokerFinish ? <p className="callout">{t('summary.jokerFinish')}</p> : null}

        <ul className="results">
          {snapshot.seats.map((seat, index) => (
            <li
              key={index}
              className={index === last.winner ? 'winner' : ''}
              data-testid="result-row"
            >
              <div className="result-head">
                <Avatar name={seat.name} seat={index} />
                <span className="grow result-name">
                  {seat.name}
                  {game.ready[index] ? (
                    <span className="result-ready" title={t('summary.ready')}>
                      <CheckIcon />
                    </span>
                  ) : null}
                </span>
                <span className="result-points">
                  {index === last.winner ? (
                    <span className="badge gold">{t('summary.out')}</span>
                  ) : (
                    <>
                      +{last.penalties[index]}
                      {last.jokerFinish ? <span className="badge warn">×2</span> : null}
                    </>
                  )}
                </span>
                <span className="result-total" title={t('summary.total')}>
                  {game.totals[index]}
                </span>
              </div>
              {last.hands[index].length > 0 ? (
                <div className="result-cards" aria-label={countPoints(last.points[index], t)}>
                  {sortHand(last.hands[index], 'rank').map((id) => (
                    <CardFace key={id} id={id} />
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- game over

export function GameOver({
  snapshot,
  game,
  onClose,
}: {
  snapshot: Snapshot;
  game: PlayerView;
  onClose: () => void;
}) {
  const t = useT();
  const busy = useTable((state) => state.busy);
  const you = snapshot.you;
  const best = Math.min(...game.totals);
  const winners = game.totals.flatMap((total, seat) => (total === best ? [seat] : []));
  const host = snapshot.seats.findIndex((seat) => seat.host);
  const standings = game.totals
    .map((total, seat) => ({ total, seat }))
    .sort((a, b) => a.total - b.total || a.seat - b.seat);

  const headline =
    winners.length === 1
      ? winners[0] === you
        ? t('over.youWin')
        : t('over.winner', { name: snapshot.seats[winners[0]].name })
      : t('over.winners', {
          names: winners.map((seat) => snapshot.seats[seat].name).join(` ${t('common.and')} `),
        });

  const leave = async (): Promise<void> => {
    if (await leaveForGood()) navigate('/');
  };

  const footer = (
    <>
      {host === you ? (
        <button
          type="button"
          className="btn primary block"
          disabled={busy}
          onClick={() => void send({ op: 'rematch' })}
          data-testid="rematch"
        >
          {t('over.rematch')}
        </button>
      ) : (
        <p className="muted center" role="status">
          {t('over.rematchWait', { name: snapshot.seats[host]?.name ?? '' })}
        </p>
      )}
      <button type="button" className="btn quiet block" onClick={() => void leave()}>
        {t('over.leave')}
      </button>
    </>
  );

  return (
    <Modal title={t('over.title')} onClose={onClose} footer={footer} wide testId="game-over">
      <div className="stack">
        <p className="headline" data-testid="winner">
          {headline}
        </p>
        <ol className="standings">
          {standings.map(({ total, seat }) => {
            const place = 1 + standings.filter((other) => other.total < total).length;
            return (
              <li key={seat} className={total === best ? 'winner' : ''}>
                <span className="place">{t('over.place', { n: place })}</span>
                <Avatar name={snapshot.seats[seat].name} seat={seat} />
                <span className="grow result-name">{snapshot.seats[seat].name}</span>
                <span className="result-total">{total}</span>
              </li>
            );
          })}
        </ol>
        <ScoreTable snapshot={snapshot} game={game} />
      </div>
    </Modal>
  );
}

// --------------------------------------------------------------------- menu

/** The host may hand over a seat whose turn has been running this long (the server decides). */
const SLOW_TURN_MS = 120_000;

export function MenuSheet({
  snapshot,
  game,
  onClose,
}: {
  snapshot: Snapshot;
  game: PlayerView;
  onClose: () => void;
}) {
  const t = useT();
  const lang = usePrefs((state) => state.lang);
  const log = useTable((state) => state.log);
  const busy = useTable((state) => state.busy);
  const [rules, setRules] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const now = useNow(true, 1000);
  const you = snapshot.you;
  const isHost = snapshot.seats[you]?.host ?? false;
  const others = snapshot.seats
    .map((seat, index) => ({ seat, index }))
    .filter(({ seat, index }) => index !== you && !seat.bot && !seat.left);

  const leave = async (): Promise<void> => {
    if (await leaveForGood()) navigate('/');
  };

  if (rules) return <RulesModal onClose={() => setRules(false)} />;

  return (
    <Modal title={t('menu.title')} onClose={onClose} testId="menu">
      <div className="stack">
        <div className="row between">
          <span>{t('menu.sound')}</span>
          <SoundToggle />
        </div>
        <div className="row between">
          <span>{t('menu.language')}</span>
          <LanguageSwitch />
        </div>
        <button type="button" className="btn block" onClick={() => setRules(true)}>
          {t('menu.rules')}
        </button>

        {isHost && snapshot.phase === 'playing' && others.length > 0 ? (
          <section className="stack">
            <h3 className="eyebrow">{t('menu.handover.title')}</h3>
            {others.map(({ seat, index }) => {
              const player = game.players[index];
              const slow =
                game.status === 'playing' &&
                game.turn === index &&
                now - game.turnStartedAt > SLOW_TURN_MS;
              const allowed = !player.auto && (seat.away || player.missed >= 1 || slow);
              return (
                <div key={index} className="row between">
                  <span className="row">
                    <Avatar name={seat.name} seat={index} />
                    {seat.name}
                  </span>
                  {player.auto ? (
                    <span className="badge warn">{t('seat.auto')}</span>
                  ) : (
                    <button
                      type="button"
                      className="btn compact"
                      disabled={!allowed || busy}
                      onClick={() => void send({ op: 'auto', seat: index, on: true })}
                      data-testid={`handover-${index}`}
                    >
                      {t('seat.bot')}
                    </button>
                  )}
                </div>
              );
            })}
            <p className="muted small">{t('menu.handover.hint')}</p>
          </section>
        ) : null}

        <section className="stack">
          <h3 className="eyebrow">{t('menu.activity')}</h3>
          {log.length === 0 ? (
            <p className="muted small">{t('menu.activity.empty')}</p>
          ) : (
            <ol className="activity" reversed>
              {log
                .slice(-14)
                .reverse()
                .map((entry) => (
                  <li key={entry.id}>{translate(lang, entry.key, entry.params)}</li>
                ))}
            </ol>
          )}
        </section>

        {confirming ? (
          <section className="stack">
            <p>{t('menu.leave.confirm')}</p>
            <div className="row">
              <button type="button" className="btn quiet grow" onClick={() => setConfirming(false)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn danger grow"
                onClick={() => void leave()}
                data-testid="leave-confirm"
              >
                {t('menu.leave.yes')}
              </button>
            </div>
          </section>
        ) : (
          <button
            type="button"
            className="btn danger block"
            onClick={() => (snapshot.phase === 'playing' ? setConfirming(true) : void leave())}
            data-testid="leave"
          >
            {t('menu.leave')}
          </button>
        )}
      </div>
    </Modal>
  );
}
