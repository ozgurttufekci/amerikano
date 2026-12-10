import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CODE_LENGTH,
  MAX_NAME_LENGTH,
  parseCode,
  parseName,
  type HealthResponse,
} from '../../protocol';
import { createRoom, health, joinRoom } from '../api';
import { Logo } from '../components/Logo';
import { PrefsBar } from '../components/PrefsBar';
import { useT } from '../i18n';
import { useInstallPrompt, useOnline } from '../pwa';
import { usePrefs } from '../prefs';
import { navigate } from '../router';
import { allSessions, saveSession } from '../sessions';
import { toast, toastError } from '../store';

export function Home() {
  const t = useT();
  const name = usePrefs((state) => state.name);
  const setName = usePrefs((state) => state.setName);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState<HealthResponse | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const online = useOnline();
  const install = useInstallPrompt();
  const tables = useMemo(
    () =>
      Object.entries(allSessions())
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, 3)
        .map(([tableCode]) => tableCode),
    [],
  );

  useEffect(() => {
    let live = true;
    health()
      .then((result) => {
        if (live) setServer(result);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const cleanName = (): string | null => {
    const clean = parseName(name);
    if (!clean) {
      toast(t('error.name_required'), 'error');
      nameInput.current?.focus();
    }
    return clean;
  };

  const create = async (): Promise<void> => {
    const clean = cleanName();
    if (!clean || busy) return;
    setBusy(true);
    try {
      const joined = await createRoom(clean);
      saveSession(joined.code, joined.token, clean);
      navigate(`/t/${joined.code}`);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };

  const join = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const parsed = parseCode(code);
    if (!parsed) {
      toast(t('home.code.invalid'), 'error');
      return;
    }
    if (allSessions()[parsed]) {
      navigate(`/t/${parsed}`);
      return;
    }
    const clean = cleanName();
    if (!clean || busy) return;
    setBusy(true);
    try {
      const joined = await joinRoom(parsed, clean);
      saveSession(joined.code, joined.token, clean);
      navigate(`/t/${joined.code}`);
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page">
      <PrefsBar />
      <div className="column">
        <Logo tagline={t('app.tagline')} />

        {!online ? <p className="notice">{t('home.offline')}</p> : null}
        {server?.volatile ? <p className="notice">{t('home.volatile')}</p> : null}

        <section className="plaque stack">
          <label className="field">
            <span>{t('home.name.label')}</span>
            <input
              ref={nameInput}
              className="input"
              value={name}
              maxLength={MAX_NAME_LENGTH}
              placeholder={t('home.name.placeholder')}
              autoComplete="nickname"
              enterKeyHint="done"
              onChange={(event) => setName(event.target.value)}
              data-testid="name"
            />
          </label>

          <button
            type="button"
            className="btn primary block"
            onClick={() => void create()}
            disabled={busy}
            data-testid="create"
          >
            {t('home.create')}
          </button>

          <div className="divider">{t('home.or')}</div>

          <form className="row" onSubmit={(event) => void join(event)}>
            <label className="grow">
              <span className="sr-only">{t('home.code.label')}</span>
              <input
                className="input code"
                value={code}
                maxLength={CODE_LENGTH}
                placeholder={t('home.code.placeholder')}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                onChange={(event) =>
                  setCode(event.target.value.toUpperCase().replace(/[^A-Z]/g, ''))
                }
                data-testid="code"
              />
            </label>
            <button type="submit" className="btn" disabled={busy} data-testid="join">
              {t('home.join')}
            </button>
          </form>
        </section>

        {tables.length > 0 ? (
          <section className="plaque stack">
            <h2 className="eyebrow">{t('home.resume.title')}</h2>
            {tables.map((tableCode) => (
              <button
                key={tableCode}
                type="button"
                className="btn quiet block"
                onClick={() => navigate(`/t/${tableCode}`)}
              >
                {t('home.resume.item', { code: tableCode })}
              </button>
            ))}
          </section>
        ) : null}

        <div className="row wrap" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn quiet compact" onClick={() => navigate('/rules')}>
            {t('home.rules')}
          </button>
          {install ? (
            <button type="button" className="btn quiet compact" onClick={install}>
              {t('home.install')}
            </button>
          ) : null}
        </div>
        <p className="muted small center">{t('home.players')}</p>
      </div>
    </main>
  );
}
