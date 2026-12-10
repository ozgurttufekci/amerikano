import { afterEach, describe, expect, it } from 'vitest';
import type { Snapshot } from '../../src/protocol';
import { handleApi, type ApiContext } from '../../src/server/http';
import { RoomHub } from '../../src/server/hub';
import { RoomService } from '../../src/server/rooms';
import { MemoryStore } from '../../src/server/store';

interface StreamItem {
  event: string;
  data: Record<string, unknown>;
}

/** The fields the tests read from a JSON reply. */
interface Reply {
  ok?: boolean;
  error?: string;
  code?: string;
  token?: string;
  snapshot?: Snapshot | null;
}

/** Reads server-sent events off a response body. */
class Events {
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly decoder = new TextDecoder();
  private buffer = '';
  private readonly queue: StreamItem[] = [];
  ended = false;

  constructor(response: Response) {
    this.reader = response.body!.getReader();
  }

  /** The next event, or null when the stream has ended. */
  async next(timeoutMs = 3_000): Promise<StreamItem | null> {
    const deadline = Date.now() + timeoutMs;
    while (this.queue.length === 0 && !this.ended) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('Timed out waiting for a stream event');
      const result = await Promise.race([
        this.reader.read(),
        new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), remaining)),
      ]);
      if (result === 'timeout') throw new Error('Timed out waiting for a stream event');
      if (result.done) {
        this.ended = true;
        break;
      }
      this.buffer += this.decoder.decode(result.value, { stream: true });
      let cut: number;
      while ((cut = this.buffer.indexOf('\n\n')) >= 0) {
        const block = this.buffer.slice(0, cut);
        this.buffer = this.buffer.slice(cut + 2);
        let event = 'message';
        let data = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event: ')) event = line.slice(7);
          else if (line.startsWith('data: ')) data += line.slice(6);
        }
        if (data) this.queue.push({ event, data: JSON.parse(data) });
      }
    }
    return this.queue.shift() ?? null;
  }

  /** Skips ahead to the first event that matches. */
  async until(match: (item: StreamItem) => boolean, timeoutMs = 3_000): Promise<StreamItem> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const item = await this.next(Math.max(1, deadline - Date.now()));
      if (!item) throw new Error('Stream ended before the expected event');
      if (match(item)) return item;
    }
  }

  async snap(match: (snapshot: Snapshot) => boolean = () => true): Promise<Snapshot> {
    const item = await this.until(
      (i) => i.event === 'snap' && match(i.data as unknown as Snapshot),
    );
    return item.data as unknown as Snapshot;
  }

  close(): Promise<void> {
    return this.reader.cancel().catch(() => {});
  }
}

const open: Events[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((events) => events.close()));
});

function server(overrides: Partial<ApiContext> = {}) {
  const store = new MemoryStore();
  const service = new RoomService(store, {
    gameConfig: { botMs: 15, stealMs: 40, breakMs: 40 },
    seed: [3],
    awayAfterMs: 60,
    leaseMs: 5_000,
  });
  const ctx: ApiContext = {
    service,
    hub: new RoomHub(service),
    streamMaxMs: 60_000,
    heartbeatMs: 60_000,
    rotateGraceMs: 30,
    volatile: false,
    rateLimit: false,
    log: () => {},
    ...overrides,
  };

  const call = (
    method: string,
    path: string,
    options: { body?: unknown; token?: string; signal?: AbortSignal; raw?: string } = {},
  ): Promise<Response> => {
    const headers: Record<string, string> = {};
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    const body =
      options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
    if (body !== undefined) headers['content-type'] = 'application/json';
    return handleApi(
      new Request(`http://test${path}`, { method, headers, body, signal: options.signal }),
      ctx,
    );
  };

  const post = async (path: string, body: unknown, token?: string) => {
    const response = await call('POST', path, { body, token });
    return { status: response.status, json: (await response.json()) as Reply };
  };

  const stream = async (code: string, token: string, signal?: AbortSignal): Promise<Events> => {
    const response = await call('GET', `/api/rooms/${code}/events`, { token, signal });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const events = new Events(response);
    open.push(events);
    return events;
  };

  /** A table with these players; returns the code and each player's token. */
  const table = async (names: string[], bots = 0) => {
    const created = await post('/api/rooms', { name: names[0] });
    const code = created.json.code as string;
    const tokens = [created.json.token as string];
    for (const name of names.slice(1)) {
      tokens.push((await post(`/api/rooms/${code}/join`, { name })).json.token!);
    }
    for (let i = 0; i < bots; i++)
      await post(`/api/rooms/${code}/actions`, { op: 'addBot' }, tokens[0]);
    return { code, tokens };
  };

  return { ctx, store, service, call, post, stream, table };
}

describe('routes', () => {
  it('reports health', async () => {
    const { call } = server();
    const response = await call('GET', '/api/health');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, store: 'memory', volatile: false });
    expect(body).not.toHaveProperty('echoMs');
  });

  it('checks on request that messages travel through the store', async () => {
    const { call, store } = server();
    expect(await (await call('GET', '/api/health?deep=1')).json()).toMatchObject({ echoMs: 0 });
    store.echo = async () => {
      throw new Error('deaf');
    };
    const failed = await call('GET', '/api/health?deep=1');
    expect(failed.status).toBe(200);
    expect(await failed.json()).toMatchObject({ ok: true, echoMs: null });
  });

  it('answers unknown paths, methods and codes with not_found', async () => {
    const { call } = server();
    for (const [method, path] of [
      ['GET', '/api/nope'],
      ['GET', '/other'],
      ['DELETE', '/api/rooms'],
      ['GET', '/api/rooms/ABCD'],
      ['GET', '/api/rooms/BCDF'],
      ['PUT', '/api/rooms/BCDF/actions'],
    ]) {
      const response = await call(method, path);
      expect([response.status, await response.json()]).toEqual([
        404,
        { ok: false, error: 'not_found' },
      ]);
    }
  });

  it('rejects bad bodies', async () => {
    const { call, post } = server();
    expect((await call('POST', '/api/rooms', { raw: '{nope' })).status).toBe(400);
    expect(
      (await call('POST', '/api/rooms', { raw: `{"name":"${'x'.repeat(20_000)}"}` })).status,
    ).toBe(400);
    expect(await post('/api/rooms', { name: ' ' })).toEqual({
      status: 400,
      json: { ok: false, error: 'name_required' },
    });
  });

  it('needs a token for commands and for the event stream', async () => {
    const { call, post, table } = server();
    const { code } = await table(['Ada', 'Leo']);
    expect((await post(`/api/rooms/${code}/actions`, { op: 'start' })).status).toBe(401);
    expect((await post(`/api/rooms/${code}/actions`, { op: 'start' }, 'x'.repeat(22))).status).toBe(
      401,
    );
    expect((await call('GET', `/api/rooms/${code}/events`)).status).toBe(401);
    expect((await call('GET', `/api/rooms/${code}/events`, { token: 'x'.repeat(22) })).status).toBe(
      401,
    );
    expect((await call('GET', '/api/rooms/BCDF/events', { token: 'x'.repeat(22) })).status).toBe(
      404,
    );
  });

  it('rejects malformed commands and reports rule errors', async () => {
    const { post, table } = server();
    const { code, tokens } = await table(['Ada', 'Leo']);
    expect((await post(`/api/rooms/${code}/actions`, { op: 'hack' }, tokens[0])).json.error).toBe(
      'bad_request',
    );
    expect((await post(`/api/rooms/${code}/actions`, { op: 'start' }, tokens[1])).json.error).toBe(
      'not_host',
    );
    expect((await post(`/api/rooms/${code}/actions`, { op: 'start' }, tokens[0])).json.ok).toBe(
      true,
    );
    const wrong = await post(
      `/api/rooms/${code}/actions`,
      { op: 'play', action: { type: 'draw' } },
      tokens[1],
    );
    expect(wrong).toEqual({ status: 400, json: { ok: false, error: 'not_your_turn' } });
  });

  it('limits how fast one client can create tables', async () => {
    const { post } = server({ rateLimit: true });
    const statuses: number[] = [];
    for (let i = 0; i < 22; i++) statuses.push((await post('/api/rooms', { name: 'Ada' })).status);
    expect(statuses.slice(0, 20).every((status) => status === 200)).toBe(true);
    expect(statuses.slice(20)).toEqual([429, 429]);
  });

  it('serves a timed test stream', async () => {
    const { call } = server();
    const events = new Events(await call('GET', '/api/diag/stream?n=3&ms=100'));
    const started = Date.now();
    const ticks = [await events.next(), await events.next(), await events.next()];
    expect(ticks.map((tick) => tick?.data.i)).toEqual([0, 1, 2]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(180);
    expect(await events.next()).toBeNull();
  });
});

describe('the event stream', () => {
  it('sends each player their own view, at once and after every change', async () => {
    const { post, stream, table } = server();
    const { code, tokens } = await table(['Ada', 'Leo']);
    const ada = await stream(code, tokens[0]);
    const leo = await stream(code, tokens[1]);
    expect((await ada.snap()).you).toBe(0);
    expect((await leo.snap()).you).toBe(1);

    await post(`/api/rooms/${code}/actions`, { op: 'start' }, tokens[0]);
    const adaStart = await ada.snap((s) => s.phase === 'playing');
    const leoStart = await leo.snap((s) => s.phase === 'playing');
    expect(adaStart.game!.hand).toHaveLength(13);
    expect(leoStart.game!.hand).toHaveLength(13);
    expect(adaStart.game!.hand).not.toEqual(leoStart.game!.hand);
    expect(adaStart.events.map((e) => e.t)).toEqual(['deal']);

    await post(`/api/rooms/${code}/actions`, { op: 'play', action: { type: 'draw' } }, tokens[0]);
    const adaDraw = await ada.snap((s) => s.events.some((e) => e.t === 'draw'));
    const leoDraw = await leo.snap((s) => s.events.some((e) => e.t === 'draw'));
    const mine = adaDraw.events.find((e) => e.t === 'draw')!;
    const theirs = leoDraw.events.find((e) => e.t === 'draw')!;
    expect(mine.t === 'draw' && mine.card).toBe(adaDraw.game!.drawn);
    expect(theirs.t === 'draw' && theirs.card).toBeNull();
    expect(JSON.stringify(leoDraw)).not.toContain(`"${adaDraw.game!.drawn}"`);
    expect(leoDraw.version).toBe(adaDraw.version);
  });

  it('keeps the game moving for bots while someone is connected', async () => {
    const { post, stream, table } = server();
    const { code, tokens } = await table(['Ada'], 2);
    const ada = await stream(code, tokens[0]);
    await post(`/api/rooms/${code}/actions`, { op: 'start' }, tokens[0]);
    const taken = (
      await post(`/api/rooms/${code}/actions`, { op: 'play', action: { type: 'take' } }, tokens[0])
    ).json.snapshot as Snapshot;
    await post(
      `/api/rooms/${code}/actions`,
      { op: 'play', action: { type: 'discard', card: taken.game!.hand[0] } },
      tokens[0],
    );
    // Both bots take their turns without anyone asking, and play returns to Ada.
    const back = await ada.snap(
      (s) => s.game?.turn === 0 && s.game.phase === 'draw' && s.version > taken.version + 1,
    );
    expect(back.game!.turn).toBe(0);
    expect(back.game!.players.map((p) => p.handCount).every((n) => n >= 1)).toBe(true);
  });

  it('closes after its maximum age and tells the client to reconnect', async () => {
    const { stream, table, store } = server({ streamMaxMs: 120 });
    const { code, tokens } = await table(['Ada', 'Leo']);
    const first = await stream(code, tokens[0]);
    await first.snap();
    const bye = await first.until((item) => item.event === 'bye');
    expect(bye.data).toEqual({ reconnect: true });

    // The client reconnects at once; the seat never shows as disconnected.
    const second = await stream(code, tokens[0]);
    await second.snap();
    expect(await first.next()).toBeNull();
    const seat = (await store.get(code))!.seats[0];
    expect(seat.conns).toHaveLength(1);
    expect(seat.goneAt).toBeNull();
    await second.close();
  });

  it('does not send a snapshot twice', async () => {
    const { post, stream, table } = server();
    const { code, tokens } = await table(['Ada', 'Leo']);
    const ada = await stream(code, tokens[0]);
    const first = await ada.snap();
    await post(`/api/rooms/${code}/actions`, { op: 'addBot' }, tokens[0]);
    // The stream's own registration comes back as a change; it is not repeated.
    const second = await ada.snap();
    expect(second.version).toBe(first.version + 1);
    expect(second.seats).toHaveLength(3);
  });

  it('delivers a change that lands while the stream is being set up', async () => {
    const { post, stream, table, store } = server();
    const { code, tokens } = await table(['Ada', 'Leo']);
    // Ada changes a setting right after Leo's stream has registered and
    // before it has started sending.
    const replace = store.replace.bind(store);
    let pending = true;
    store.replace = async (...args: Parameters<typeof replace>) => {
      const ok = await replace(...args);
      if (pending) {
        pending = false;
        await post(
          `/api/rooms/${code}/actions`,
          { op: 'settings', settings: { turnSeconds: 45 } },
          tokens[0],
        );
      }
      return ok;
    };

    const leo = await stream(code, tokens[1]);
    const first = await leo.snap();
    expect(first.settings.turnSeconds).toBe(90);
    const second = await leo.snap();
    expect(second.settings.turnSeconds).toBe(45);
    expect(second.version).toBe(first.version + 1);
  });

  it('records nothing for a request whose client has already gone', async () => {
    const { call, ctx, store, table } = server();
    const { code, tokens } = await table(['Ada', 'Leo']);
    const before = (await store.get(code))!.version;
    const gone = new AbortController();
    gone.abort();
    const response = await call('GET', `/api/rooms/${code}/events`, {
      token: tokens[0],
      signal: gone.signal,
    });
    expect(response.status).toBe(204);
    expect((await store.get(code))!.version).toBe(before);
    expect(ctx.hub.size).toBe(0);
  });

  it('keeps a player present while one of their two tabs stays open', async () => {
    const { stream, table, store } = server();
    const { code, tokens } = await table(['Ada', 'Leo']);
    const tab1 = await stream(code, tokens[0]);
    await tab1.snap();
    const closing = new AbortController();
    const tab2 = await stream(code, tokens[0], closing.signal);
    await tab2.snap();
    closing.abort();

    // Well past the time after which a seat without a stream is shown as away.
    await new Promise((resolve) => setTimeout(resolve, 250));
    const seat = (await store.get(code))!.seats[0];
    expect(seat.conns).toHaveLength(1);
    expect(seat.away).toBe(false);
  });

  it('notices when a player goes away and shows it to the others', async () => {
    const { stream, table } = server();
    const { code, tokens } = await table(['Ada', 'Leo']);
    const ada = await stream(code, tokens[0]);
    const abort = new AbortController();
    const leo = await stream(code, tokens[1], abort.signal);
    await leo.snap();
    await ada.snap((s) => s.seats[1].away === false && s.version >= 4);
    abort.abort();
    const away = await ada.snap((s) => s.seats[1].away);
    expect(away.seats.map((s) => s.away)).toEqual([false, true]);

    // Coming back clears it.
    const again = await stream(code, tokens[1]);
    await again.snap();
    expect((await ada.snap((s) => !s.seats[1].away)).seats[1].away).toBe(false);
  });

  it('ends for a player the host removes', async () => {
    const { post, stream, table } = server();
    const { code, tokens } = await table(['Ada', 'Leo']);
    const leo = await stream(code, tokens[1]);
    await leo.snap();
    await post(`/api/rooms/${code}/actions`, { op: 'removeSeat', seat: 1 }, tokens[0]);
    const bye = await leo.until((item) => item.event === 'bye');
    expect(bye.data).toEqual({ reconnect: false, reason: 'removed' });
    expect(await leo.next()).toBeNull();
  });

  it('ends when the table is closed', async () => {
    const { post, stream, table } = server();
    const { code, tokens } = await table(['Ada', 'Leo']);
    const leo = await stream(code, tokens[1]);
    await leo.snap();
    await post(`/api/rooms/${code}/actions`, { op: 'leave' }, tokens[0]);
    expect((await leo.snap((s) => s.seats.length === 1)).seats[0]).toMatchObject({
      name: 'Leo',
      host: true,
    });
    const left = await post(`/api/rooms/${code}/actions`, { op: 'leave' }, tokens[1]);
    expect(left.json).toEqual({ ok: true, snapshot: null });
    const bye = await leo.until((item) => item.event === 'bye');
    expect(bye.data).toEqual({ reconnect: false, reason: 'closed' });
  });

  it('carries reactions', async () => {
    const { post, stream, table } = server();
    const { code, tokens } = await table(['Ada', 'Leo']);
    const ada = await stream(code, tokens[0]);
    await ada.snap();
    await post(`/api/rooms/${code}/actions`, { op: 'react', emoji: '🔥' }, tokens[1]);
    const fx = await ada.until((item) => item.event === 'fx');
    expect(fx.data).toMatchObject({ seat: 1, emoji: '🔥' });
  });

  it('sends a heartbeat so that idle connections stay open', async () => {
    const { call, table } = server({ heartbeatMs: 40 });
    const { code, tokens } = await table(['Ada', 'Leo']);
    const response = await call('GET', `/api/rooms/${code}/events`, { token: tokens[0] });
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const deadline = Date.now() + 2_000;
    while (!text.includes(': hb') && Date.now() < deadline) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value);
    }
    await reader.cancel();
    expect(text).toContain(': hb\n\n');
  });
});

describe('the hub', () => {
  it('is not set back by a state that is older than the one it knows', async () => {
    const { ctx, post, service, store, table } = server();
    const { code, tokens } = await table(['Ada'], 1);
    // An old state in which nothing is due: the only player is away and no game is on.
    await new Promise((resolve) => setTimeout(resolve, 80));
    await service.tick(code);
    const stale = (await store.get(code))!;
    expect(service.nextWake(stale)).toBeNull();

    await ctx.hub.join(code, () => {});
    await post(`/api/rooms/${code}/actions`, { op: 'start' }, tokens[0]);
    const taken = (
      await post(`/api/rooms/${code}/actions`, { op: 'play', action: { type: 'take' } }, tokens[0])
    ).json.snapshot as Snapshot;
    await post(
      `/api/rooms/${code}/actions`,
      { op: 'play', action: { type: 'discard', card: taken.game!.hand[0] } },
      tokens[0],
    );
    // The hub has heard that the computer player is to move. The old state turns up late.
    await Promise.resolve();
    ctx.hub.observe(stale);

    const deadline = Date.now() + 2_000;
    let turn = 1;
    while (turn !== 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      turn = (await store.get(code))!.game!.round.turn;
    }
    expect(turn).toBe(0);
  });
});
