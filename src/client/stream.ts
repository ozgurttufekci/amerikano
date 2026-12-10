/**
 * The live connection to a table: a server-sent event stream read with
 * fetch (so that the seat token can go in a header), kept open across
 * drops, server-side rotation, sleep and network changes.
 *
 * Every message is a complete snapshot, so nothing needs replaying after a
 * reconnect.
 */

import type { Reaction, Snapshot } from '../protocol';

export type StreamStatus = 'connecting' | 'open' | 'reconnecting' | 'paused';
export type StreamEnd = 'removed' | 'closed' | 'unauthorized' | 'not_found';

export interface StreamHandlers {
  onSnapshot(snapshot: Snapshot): void;
  onReaction(reaction: Reaction): void;
  onStatus(status: StreamStatus): void;
  /** The stream is over for good: the seat or the table no longer exists. */
  onEnd(reason: StreamEnd): void;
}

/** Nothing for this long (the server sends a heartbeat every 15 s) means the connection is dead. */
const STALL_MS = 40_000;
/** Coming back to the page after a silence this long, the connection is replaced at once. */
const QUIET_MS = 17_000;
/** The server has this long to answer a request for a stream. */
const CONNECT_MS = 15_000;
/** An attempt that began less than this long ago is not interrupted by another. */
const JUST_NOW_MS = 1_500;
/** A hidden tab keeps its stream this long, then lets go to save server time. */
const HIDDEN_GRACE_MS = 60_000;
const MAX_BACKOFF_MS = 10_000;

export function openStream(code: string, token: string, handlers: StreamHandlers): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let stall: ReturnType<typeof setTimeout> | null = null;
  let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let paused = false;
  let everOpen = false;
  let lastData = Date.now();
  let attempting = false;
  let startedAt = 0;

  const clearTimers = (): void => {
    if (retry) clearTimeout(retry);
    if (stall) clearTimeout(stall);
    retry = null;
    stall = null;
  };

  const armStall = (ms = STALL_MS): void => {
    if (stall) clearTimeout(stall);
    stall = setTimeout(() => controller?.abort(), ms);
  };

  /** Waking up can announce itself twice (the page is visible, the network is back). */
  const underWay = (): boolean => attempting && Date.now() - startedAt < JUST_NOW_MS;

  const schedule = (delay: number): void => {
    if (stopped || paused) return;
    clearTimers();
    retry = setTimeout(() => void run(), delay);
  };

  const end = (reason: StreamEnd): void => {
    stopped = true;
    clearTimers();
    controller?.abort();
    handlers.onEnd(reason);
  };

  const handle = (event: string, data: string): 'continue' | 'reconnect' | 'stop' => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return 'continue';
    }
    if (event === 'snap') handlers.onSnapshot(parsed as Snapshot);
    else if (event === 'fx') handlers.onReaction(parsed as Reaction);
    else if (event === 'bye') {
      const bye = parsed as { reconnect: boolean; reason?: StreamEnd };
      if (bye.reconnect) return 'reconnect';
      end(bye.reason === 'removed' ? 'removed' : 'closed');
      return 'stop';
    }
    return 'continue';
  };

  async function run(): Promise<void> {
    if (stopped || paused) return;
    controller?.abort();
    const mine = new AbortController();
    controller = mine;
    attempting = true;
    startedAt = Date.now();
    handlers.onStatus(everOpen ? 'reconnecting' : 'connecting');

    let planned = false;
    try {
      armStall(CONNECT_MS);
      const response = await fetch(`/api/rooms/${code}/events`, {
        headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' },
        signal: mine.signal,
        cache: 'no-store',
      });
      if (response.status === 401) return end('unauthorized');
      if (response.status === 404) return end('not_found');
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      armStall();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        armStall();
        lastData = Date.now();
        buffer += decoder.decode(value, { stream: true });
        let cut: number;
        while ((cut = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          let event = 'message';
          let data = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event: ')) event = line.slice(7);
            else if (line.startsWith('data: ')) data += line.slice(6);
          }
          if (!data) continue;
          if (!everOpen || failures > 0) {
            everOpen = true;
            failures = 0;
          }
          handlers.onStatus('open');
          const outcome = handle(event, data);
          if (outcome === 'stop') return;
          if (outcome === 'reconnect') planned = true;
        }
        if (planned) break;
      }
    } catch {
      // Dropped, aborted or refused: fall through and try again.
    } finally {
      if (mine === controller) attempting = false;
    }
    if (stopped || paused || mine !== controller) return;
    if (stall) clearTimeout(stall);
    if (planned) {
      schedule(0);
      return;
    }
    failures++;
    handlers.onStatus('reconnecting');
    const backoff = Math.min(MAX_BACKOFF_MS, 400 * 2 ** Math.min(failures, 5));
    schedule(backoff * (0.6 + Math.random() * 0.4));
  }

  const onVisibility = (): void => {
    if (stopped) return;
    if (document.hidden) {
      if (!hiddenTimer) {
        hiddenTimer = setTimeout(() => {
          paused = true;
          clearTimers();
          controller?.abort();
          handlers.onStatus('paused');
        }, HIDDEN_GRACE_MS);
      }
      return;
    }
    if (hiddenTimer) clearTimeout(hiddenTimer);
    hiddenTimer = null;
    // A phone that was asleep may hold a connection that died without a word.
    if (paused || (Date.now() - lastData > QUIET_MS && !underWay())) {
      paused = false;
      failures = 0;
      void run();
    }
  };

  const onOnline = (): void => {
    if (stopped || paused || underWay()) return;
    failures = 0;
    void run();
  };

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  void run();

  return () => {
    stopped = true;
    clearTimers();
    if (hiddenTimer) clearTimeout(hiddenTimer);
    controller?.abort();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', onOnline);
  };
}
