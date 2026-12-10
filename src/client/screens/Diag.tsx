/** /diag: checks from this device that the server answers and that live updates are not buffered. */

import { useEffect, useState } from 'react';
import type { HealthResponse } from '../../protocol';
import { health } from '../api';
import { PrefsBar } from '../components/PrefsBar';
import { useT } from '../i18n';
import { navigate } from '../router';

const TICKS = 8;
const EVERY_MS = 400;

type StreamResult =
  | { state: 'idle' | 'running' }
  | { state: 'ok'; seconds: number }
  | { state: 'buffered' }
  | { state: 'failed'; error: string };

/** Reads the test stream and reports when each tick arrived, in milliseconds from the first. */
async function measureStream(): Promise<number[]> {
  const response = await fetch(`/api/diag/stream?n=${TICKS}&ms=${EVERY_MS}`, { cache: 'no-store' });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const arrivals: number[] = [];
  let start = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const text = decoder.decode(value, { stream: true });
    const count = text.split('event: tick').length - 1;
    const now = performance.now();
    if (arrivals.length === 0) start = now;
    for (let i = 0; i < count; i++) arrivals.push(now - start);
  }
  return arrivals;
}

export function Diag() {
  const t = useT();
  const [server, setServer] = useState<HealthResponse | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [clock, setClock] = useState<number | null>(null);
  const [stream, setStream] = useState<StreamResult>({ state: 'idle' });

  useEffect(() => {
    let live = true;
    const sent = Date.now();
    health(true)
      .then((result) => {
        if (!live) return;
        setServer(result);
        setClock(Math.round(result.now - (sent + Date.now()) / 2));
      })
      .catch((error: Error) => {
        if (live) setServerError(error.message);
      });
    return () => {
      live = false;
    };
  }, []);

  const run = async (): Promise<void> => {
    setStream({ state: 'running' });
    try {
      const arrivals = await measureStream();
      const span = arrivals[arrivals.length - 1] ?? 0;
      const expected = (TICKS - 1) * EVERY_MS;
      // Unbuffered ticks are spread over the whole test; buffered ones arrive together.
      if (arrivals.length >= TICKS && span >= expected * 0.6) {
        setStream({ state: 'ok', seconds: Math.round(span / 100) / 10 });
      } else {
        setStream({ state: 'buffered' });
      }
    } catch (error) {
      setStream({ state: 'failed', error: (error as Error).message });
    }
  };

  const storeText = !server
    ? '…'
    : server.volatile
      ? t('diag.store.volatile')
      : server.store === 'redis'
        ? t('diag.store.redis')
        : t('diag.store.memory');

  return (
    <main className="page">
      <PrefsBar />
      <div className="column">
        <section className="plaque stack">
          <h1 className="title">{t('diag.title')}</h1>
          <p className="muted small">{t('diag.intro')}</p>

          <h2 className="eyebrow">{t('diag.server')}</h2>
          {serverError ? (
            <p className="notice" data-testid="diag-server">
              {t('diag.failed', { error: serverError })}
            </p>
          ) : (
            <dl className="facts" data-testid="diag-server">
              <dt>{t('diag.store')}</dt>
              <dd
                data-ok={server ? String(server.store === 'redis' || !server.volatile) : undefined}
              >
                {storeText}
              </dd>
              <dt>{t('diag.storeMs')}</dt>
              <dd>{server?.storeMs != null ? t('diag.ms', { n: server.storeMs }) : '…'}</dd>
              <dt>{t('diag.echo')}</dt>
              <dd
                data-testid="diag-echo"
                data-ok={
                  server && server.echoMs !== undefined ? String(server.echoMs !== null) : undefined
                }
              >
                {!server
                  ? '…'
                  : server.echoMs === undefined
                    ? '–'
                    : server.echoMs === null
                      ? t('diag.echo.failed')
                      : t('diag.ms', { n: server.echoMs })}
              </dd>
              <dt>{t('diag.region')}</dt>
              <dd>{server ? (server.region ?? '–') : '…'}</dd>
              <dt>{t('diag.version')}</dt>
              <dd>{server ? `${server.commit ?? '–'} · Node ${server.node}` : '…'}</dd>
              <dt>{t('diag.clock')}</dt>
              <dd>{clock != null ? t('diag.ms', { n: clock }) : '…'}</dd>
            </dl>
          )}

          <h2 className="eyebrow">{t('diag.stream')}</h2>
          <p role="status" data-testid="diag-stream" data-state={stream.state}>
            {stream.state === 'running' ? t('diag.running') : null}
            {stream.state === 'ok' ? t('diag.stream.ok', { n: TICKS, s: stream.seconds }) : null}
            {stream.state === 'buffered' ? t('diag.stream.buffered') : null}
            {stream.state === 'failed' ? t('diag.failed', { error: stream.error }) : null}
          </p>
          <button
            type="button"
            className="btn primary block"
            disabled={stream.state === 'running'}
            onClick={() => void run()}
            data-testid="diag-run"
          >
            {t('diag.run')}
          </button>
          <button type="button" className="btn quiet block" onClick={() => navigate('/')}>
            {t('common.home')}
          </button>
        </section>
      </div>
    </main>
  );
}
