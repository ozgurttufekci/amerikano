import { useState } from 'react';
import { deckCountFor } from '../../engine';
import { MAX_SEATS, MIN_SEATS, TURN_SECONDS, type TurnSeconds } from '../../protocol';
import { Avatar } from '../components/Avatar';
import { BotIcon, CopyIcon, CrownIcon, ShareIcon } from '../components/icons';
import { PrefsBar } from '../components/PrefsBar';
import { RulesModal } from '../components/Rules';
import { contractText } from '../game/cardText';
import { useT } from '../i18n';
import { navigate } from '../router';
import { leaveForGood, send, toast, useTable } from '../store';

const ROUNDS = Array.from({ length: 13 }, (_, i) => i + 1);

export function Lobby() {
  const t = useT();
  const snapshot = useTable((state) => state.snapshot);
  const busy = useTable((state) => state.busy);
  const [leaving, setLeaving] = useState(false);
  const [rules, setRules] = useState(false);
  if (!snapshot) return null;

  const { code, seats, settings, you } = snapshot;
  const host = seats.findIndex((seat) => seat.host);
  const isHost = host === you;
  const link = `${window.location.origin}/t/${code}`;
  const canShare = typeof navigator.share === 'function';

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(link);
      toast(t('lobby.copied'));
    } catch {
      window.prompt(t('lobby.copy'), link);
    }
  };

  const share = (): void => {
    navigator
      .share({ title: 'Amerikano', text: t('lobby.share.text'), url: link })
      .catch(() => undefined);
  };

  const leave = async (): Promise<void> => {
    setLeaving(true);
    if (await leaveForGood()) navigate('/');
    else setLeaving(false);
  };

  return (
    <main className="page" data-testid="lobby">
      <PrefsBar />
      <div className="column">
        <section className="plaque stack center">
          <p className="eyebrow">{t('lobby.table')}</p>
          <p
            className="code-display"
            data-testid="table-code"
            aria-label={code.split('').join(' ')}
          >
            {code}
          </p>
          <p className="muted small">{t('lobby.invite')}</p>
          <div className="row wrap" style={{ justifyContent: 'center' }}>
            <button type="button" className="btn compact" onClick={() => void copy()}>
              <CopyIcon />
              {t('lobby.copy')}
            </button>
            {canShare ? (
              <button type="button" className="btn compact" onClick={share}>
                <ShareIcon />
                {t('lobby.share')}
              </button>
            ) : null}
          </div>
        </section>

        <section className="plaque stack">
          <div className="row between">
            <h2 className="eyebrow">{t('lobby.seats', { n: seats.length, max: MAX_SEATS })}</h2>
            <span className="muted small">
              {t(deckCountFor(seats.length) === 3 ? 'lobby.decks.3' : 'lobby.decks.2')}
            </span>
          </div>
          <ul className="seat-list">
            {seats.map((seat, index) => (
              <li key={index} className="seat-row" data-testid="lobby-seat">
                <Avatar name={seat.name} seat={index} />
                <span className="grow seat-name">{seat.name}</span>
                {index === you ? <span className="badge">{t('common.you')}</span> : null}
                {seat.host ? (
                  <span className="badge gold">
                    <CrownIcon />
                    {t('lobby.host')}
                  </span>
                ) : null}
                {seat.bot ? (
                  <span className="badge teal">
                    <BotIcon />
                    {t('lobby.bot')}
                  </span>
                ) : null}
                {seat.away && !seat.bot ? (
                  <span className="badge warn">{t('lobby.away')}</span>
                ) : null}
                {isHost && index !== you ? (
                  <button
                    type="button"
                    className="icon-btn small"
                    aria-label={t('lobby.remove', { name: seat.name })}
                    disabled={busy}
                    onClick={() => void send({ op: 'removeSeat', seat: index })}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        d="M6 6l12 12M18 6L6 18"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                ) : null}
              </li>
            ))}
            {isHost && seats.length < MAX_SEATS ? (
              <li>
                <button
                  type="button"
                  className="btn quiet block"
                  disabled={busy}
                  onClick={() => void send({ op: 'addBot' })}
                  data-testid="add-bot"
                >
                  <BotIcon />
                  {t('lobby.addBot')}
                </button>
              </li>
            ) : null}
          </ul>
        </section>

        <section className="plaque stack">
          <h2 className="eyebrow">{t('lobby.settings')}</h2>
          <label className="field">
            <span>{t('lobby.startRound')}</span>
            <select
              className="select"
              value={settings.startingRound}
              disabled={!isHost || busy}
              onChange={(event) =>
                void send({
                  op: 'settings',
                  settings: { startingRound: Number(event.target.value) },
                })
              }
              data-testid="start-round"
            >
              {ROUNDS.map((round) => (
                <option key={round} value={round}>
                  {round} · {contractText(round, t)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t('lobby.timer')}</span>
            <select
              className="select"
              value={settings.turnSeconds}
              disabled={!isHost || busy}
              onChange={(event) =>
                void send({
                  op: 'settings',
                  settings: { turnSeconds: Number(event.target.value) as TurnSeconds },
                })
              }
              data-testid="turn-timer"
            >
              {TURN_SECONDS.map((seconds) => (
                <option key={seconds} value={seconds}>
                  {seconds === 0 ? t('lobby.timer.off') : t('lobby.timer.seconds', { n: seconds })}
                </option>
              ))}
            </select>
          </label>
        </section>

        {isHost ? (
          <>
            <button
              type="button"
              className="btn primary block"
              disabled={busy || seats.length < MIN_SEATS}
              onClick={() => void send({ op: 'start' })}
              data-testid="start"
            >
              {t('lobby.start')}
            </button>
            {seats.length < MIN_SEATS ? (
              <p className="muted small center">{t('lobby.needPlayers')}</p>
            ) : null}
          </>
        ) : (
          <p className="muted center" role="status">
            {t('lobby.waiting', { name: seats[host]?.name ?? '' })}
          </p>
        )}

        <div className="row wrap" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn quiet compact" onClick={() => setRules(true)}>
            {t('home.rules')}
          </button>
          <button
            type="button"
            className="btn danger compact"
            disabled={leaving}
            onClick={() => void leave()}
            data-testid="leave"
          >
            {t('lobby.leave')}
          </button>
        </div>
      </div>
      {rules ? <RulesModal onClose={() => setRules(false)} /> : null}
    </main>
  );
}
