/**
 * /t/CODE: gets the visitor a seat (or tells them why not), keeps the live
 * connection open, and shows the lobby or the game.
 */

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  MAX_NAME_LENGTH,
  parseCode,
  parseName,
  type RoomInfo,
  type Snapshot,
} from '../../protocol';
import { ApiFault, joinRoom, roomInfo } from '../api';
import { PrefsBar } from '../components/PrefsBar';
import Game from '../game/Game';
import { useT } from '../i18n';
import { usePrefs } from '../prefs';
import { navigate } from '../router';
import { getSession, saveSession } from '../sessions';
import { enterTable, exitTable, toastError, useTable } from '../store';
import { Lobby } from './Lobby';

function Message({
  title,
  body,
  children,
}: {
  title: string;
  body?: string;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <main className="page">
      <PrefsBar />
      <div className="column">
        <section className="plaque stack center">
          <h1 className="title">{title}</h1>
          {body ? <p className="muted">{body}</p> : null}
          {children}
          <button type="button" className="btn block" onClick={() => navigate('/')}>
            {t('common.home')}
          </button>
        </section>
      </div>
    </main>
  );
}

/** Shown while the table is being reached; offers the connection check if that takes long. */
function Waiting({ text }: { text: string }) {
  const t = useT();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 7_000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <main className="page">
      <div className="column">
        <p className="muted center" role="status">
          {text}
        </p>
        {slow ? (
          <section className="plaque stack center">
            <p>{t('conn.slow')}</p>
            <button type="button" className="btn block" onClick={() => navigate('/diag')}>
              {t('diag.title')}
            </button>
            <button type="button" className="btn quiet block" onClick={() => navigate('/')}>
              {t('common.home')}
            </button>
          </section>
        ) : null}
      </div>
    </main>
  );
}

/** For a visitor without a seat: shows who is there and asks for a name. */
function JoinGate({
  code,
  onJoined,
}: {
  code: string;
  onJoined: (token: string, snapshot: Snapshot) => void;
}) {
  const t = useT();
  const name = usePrefs((state) => state.name);
  const setName = usePrefs((state) => state.setName);
  const [info, setInfo] = useState<RoomInfo | 'missing' | 'unreachable' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    roomInfo(code)
      .then((room) => {
        if (live) setInfo(room);
      })
      .catch((error: unknown) => {
        if (!live) return;
        const missing = error instanceof ApiFault && error.code === 'not_found';
        setInfo(missing ? 'missing' : 'unreachable');
      });
    return () => {
      live = false;
    };
  }, [code, attempt]);

  if (info === null) return <Waiting text={t('common.loading')} />;
  if (info === 'missing') {
    return <Message title={t('join.notFound.title')} body={t('join.notFound.body', { code })} />;
  }
  if (info === 'unreachable') {
    return (
      <Message title={t('lobby.table')} body={t('error.network')}>
        <button
          type="button"
          className="btn primary block"
          onClick={() => {
            setInfo(null);
            setAttempt(attempt + 1);
          }}
        >
          {t('common.retry')}
        </button>
      </Message>
    );
  }
  if (info.phase !== 'lobby') {
    return (
      <Message title={t('join.inProgress.title')} body={t('join.inProgress.body', { code })} />
    );
  }

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const clean = parseName(name);
    if (!clean) {
      toastError(new ApiFault('name_required'));
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const joined = await joinRoom(code, clean);
      saveSession(code, joined.token, clean);
      onJoined(joined.token, joined.snapshot);
    } catch (error) {
      toastError(error);
      if (
        error instanceof ApiFault &&
        (error.code === 'in_progress' || error.code === 'not_found')
      ) {
        setInfo(error.code === 'not_found' ? 'missing' : { ...info, phase: 'playing' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page">
      <PrefsBar />
      <div className="column">
        <form className="plaque stack" onSubmit={(event) => void submit(event)}>
          <h1 className="title">{t('join.title', { code })}</h1>
          <p className="muted">
            {t('join.players', { names: info.seats.map((seat) => seat.name).join(', ') })}
          </p>
          <label className="field">
            <span>{t('home.name.label')}</span>
            <input
              className="input"
              value={name}
              maxLength={MAX_NAME_LENGTH}
              placeholder={t('home.name.placeholder')}
              autoComplete="nickname"
              autoFocus
              onChange={(event) => setName(event.target.value)}
              data-testid="name"
            />
          </label>
          <button
            type="submit"
            className="btn primary block"
            disabled={busy}
            data-testid="take-seat"
          >
            {t('join.button')}
          </button>
          <button type="button" className="btn quiet block" onClick={() => navigate('/')}>
            {t('common.home')}
          </button>
        </form>
      </div>
    </main>
  );
}

function Seated({ code }: { code: string }) {
  const t = useT();
  const [token, setToken] = useState<string | null>(() => getSession(code)?.token ?? null);
  const first = useRef<Snapshot | null>(null);
  const ended = useTable((state) => state.ended);
  const phase = useTable((state) => (state.code === code ? (state.snapshot?.phase ?? null) : null));

  useEffect(() => {
    if (!token) return;
    enterTable(code, token, first.current);
    first.current = null;
    return exitTable;
  }, [code, token]);

  // A seat that the server no longer knows: start again as a visitor.
  const lost = ended === 'unauthorized' || ended === 'not_found';
  useEffect(() => {
    if (lost) setToken(null);
  }, [lost]);

  if (!token || lost) {
    return (
      <JoinGate
        code={code}
        onJoined={(newToken, snapshot) => {
          first.current = snapshot;
          setToken(newToken);
        }}
      />
    );
  }
  if (ended === 'removed') {
    return <Message title={t('join.removed.title')} body={t('join.removed.body', { code })} />;
  }
  if (ended === 'closed') {
    return <Message title={t('join.closed.title')} body={t('join.closed.body', { code })} />;
  }
  if (phase === null) return <Waiting text={t('conn.connecting')} />;
  if (phase === 'lobby') return <Lobby />;
  // The table is part of the main bundle on purpose: a page that is open
  // during a deployment never has to fetch code that no longer exists.
  return <Game />;
}

export function TableScreen({ code }: { code: string }) {
  const t = useT();
  const valid = parseCode(code);
  if (!valid) {
    return <Message title={t('join.notFound.title')} body={t('join.notFound.body', { code })} />;
  }
  return <Seated key={valid} code={valid} />;
}
