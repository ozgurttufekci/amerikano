/**
 * The HTTP API, written against the web Request and Response types so that
 * the same code runs under Vite in development, under plain Node, and as a
 * Vercel function.
 *
 *   GET  /api/health
 *   GET  /api/diag/stream             a timed test stream, for checking a deployment
 *   POST /api/rooms                   create a table
 *   GET  /api/rooms/:code             what anyone may know about a table
 *   POST /api/rooms/:code/join
 *   POST /api/rooms/:code/actions     a command from a seated player
 *   GET  /api/rooms/:code/events      server-sent stream of snapshots
 */

import { randomUUID } from 'node:crypto';
import {
  parseCode,
  parseCommand,
  type ApiErrorCode,
  type ApiFailure,
  type CommandResponse,
  type HealthResponse,
  type InfoResponse,
  type JoinResponse,
} from '../protocol';
import type { Logger, RoomHub } from './hub';
import { ApiError, hashToken, type RoomService } from './rooms';
import type { RoomMessage } from './store';

export interface ApiContext {
  service: RoomService;
  hub: RoomHub;
  /** A stream is closed after this long and the client reconnects. */
  streamMaxMs: number;
  heartbeatMs: number;
  /** After a planned close, how long the old stream waits for its replacement. */
  rotateGraceMs: number;
  /** Games are kept in memory although the host runs several instances. */
  volatile: boolean;
  /** Apply the per-client request limits. */
  rateLimit: boolean;
  log: Logger;
}

const MAX_BODY_BYTES = 16 * 1024;
/** Changes kept for a stream that is still being set up; each one is a complete snapshot. */
const MAX_EARLY_MESSAGES = 8;

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

const STREAM_HEADERS = {
  'content-type': 'text/event-stream; charset=utf-8',
  'cache-control': 'no-cache, no-transform',
  'x-accel-buffering': 'no',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function statusFor(code: ApiErrorCode): number {
  switch (code) {
    case 'unauthorized':
      return 401;
    case 'not_found':
      return 404;
    case 'conflict':
      return 409;
    case 'too_many_requests':
      return 429;
    case 'server_error':
      return 500;
    default:
      return 400;
  }
}

function failure(code: ApiErrorCode): Response {
  const body: ApiFailure = { ok: false, error: code };
  return json(statusFor(code), body);
}

// ------------------------------------------------------------- rate limits

const windows = new Map<string, { count: number; resetAt: number }>();

/** A fixed-window limit per key. Per process, so only a rough guard. */
function allow(ctx: ApiContext, key: string, max: number, windowMs: number): boolean {
  if (!ctx.rateLimit) return true;
  const now = Date.now();
  if (windows.size > 20_000) {
    for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
  }
  const current = windows.get(key);
  if (!current || current.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  current.count++;
  return current.count <= max;
}

function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  return forwarded ? forwarded.split(',')[0].trim() : 'local';
}

function bearer(request: Request): string | null {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer\s+([A-Za-z0-9_-]{16,64})$/.exec(header);
  return match ? match[1] : null;
}

async function readJson(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) throw new ApiError('bad_request');
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiError('bad_request');
  if (text.length === 0) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError('bad_request');
  }
}

// ------------------------------------------------------------------ streams

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

async function openEvents(
  request: Request,
  ctx: ApiContext,
  code: string,
  token: string,
): Promise<Response> {
  const conn = randomUUID();
  const tokenHash = hashToken(token);
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let closed = false;
  let live = false;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let lifetime: ReturnType<typeof setTimeout> | null = null;

  const write = (text: string): void => {
    if (closed || !controller) return;
    try {
      controller.enqueue(encoder.encode(text));
    } catch {
      // The reader has gone away.
    }
  };

  /** Version of the newest snapshot written to this stream. */
  let sent = 0;
  /** Changes that arrived while the stream was being set up. */
  const early: RoomMessage[] = [];

  const handle = (message: RoomMessage): void => {
    if (message.kind === 'fx') {
      write(sse('fx', message.reaction));
    } else if (message.kind === 'gone') {
      write(sse('bye', { reconnect: false, reason: 'closed' }));
      void finish(false);
    } else if (message.room.version > sent) {
      const seat = ctx.service.seatOf(message.room, tokenHash);
      if (seat < 0) {
        write(sse('bye', { reconnect: false, reason: 'removed' }));
        void finish(false);
      } else {
        sent = message.room.version;
        write(sse('snap', ctx.service.snapshot(message.room, seat, message.events)));
      }
    }
  };

  const listener = (message: RoomMessage): void => {
    if (closed) return;
    if (live) handle(message);
    else {
      early.push(message);
      if (early.length > MAX_EARLY_MESSAGES) early.shift();
    }
  };

  // Listen before registering, so that no change can slip in between.
  const leave = await ctx.hub.join(code, listener);
  if (request.signal.aborted) {
    // The client has already gone; do not record a connection for it.
    leave();
    return new Response(null, { status: 204 });
  }

  const finish = async (planned: boolean): Promise<void> => {
    if (closed) return;
    if (planned) write(sse('bye', { reconnect: true }));
    closed = true;
    live = false;
    if (heartbeat) clearInterval(heartbeat);
    if (lifetime) clearTimeout(lifetime);
    leave();
    try {
      // After a planned close the client reconnects at once. Waiting a moment
      // lets the new stream register first, so that the seat is never
      // recorded as having no connection.
      if (planned) await new Promise((resolve) => setTimeout(resolve, ctx.rotateGraceMs));
      await ctx.service.disconnect(code, tokenHash, conn);
    } catch (error) {
      ctx.log('disconnect failed', error);
    }
    try {
      controller?.close();
    } catch {
      // Already closed by the reader.
    }
  };

  let connected: Awaited<ReturnType<RoomService['connect']>>;
  try {
    connected = await ctx.service.connect(code, token, conn);
  } catch (error) {
    leave();
    throw error;
  }

  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      live = true;
      sent = connected.room.version;
      write(sse('snap', ctx.service.snapshot(connected.room, connected.seat)));
      // Anything newer that arrived in the meantime follows at once.
      // Reactions from before the stream opened are not worth showing.
      for (const message of early.splice(0)) if (message.kind !== 'fx') handle(message);
      ctx.hub.observe(connected.room);
      heartbeat = setInterval(() => write(': hb\n\n'), ctx.heartbeatMs);
      lifetime = setTimeout(() => void finish(true), ctx.streamMaxMs);
    },
    cancel() {
      return finish(false);
    },
  });
  request.signal.addEventListener('abort', () => void finish(false));
  if (request.signal.aborted) void finish(false);
  return new Response(stream, { status: 200, headers: STREAM_HEADERS });
}

/** Sends a tick every `ms` milliseconds, so a client can tell whether streams arrive unbuffered. */
function diagStream(request: Request, url: URL): Response {
  const count = Math.min(20, Math.max(1, Number(url.searchParams.get('n')) || 6));
  const every = Math.min(2_000, Math.max(100, Number(url.searchParams.get('ms')) || 500));
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let i = 0;
      const tick = (): void => {
        controller.enqueue(encoder.encode(sse('tick', { i, t: Date.now() })));
        if (++i >= count) {
          if (timer) clearInterval(timer);
          controller.close();
        }
      };
      tick();
      if (count > 1) timer = setInterval(tick, every);
    },
    cancel() {
      if (timer) clearInterval(timer);
    },
  });
  request.signal.addEventListener('abort', () => {
    if (timer) clearInterval(timer);
  });
  return new Response(stream, { status: 200, headers: STREAM_HEADERS });
}

// ------------------------------------------------------------------ routing

async function route(request: Request, ctx: ApiContext): Promise<Response> {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const method = request.method.toUpperCase();
  if (parts[0] !== 'api') return failure('not_found');

  if (parts.length === 2 && parts[1] === 'health' && method === 'GET') {
    let storeMs: number | null = null;
    try {
      storeMs = Math.round(await ctx.service.store.ping());
    } catch (error) {
      ctx.log('store ping failed', error);
    }
    const body: HealthResponse = {
      ok: true,
      store: ctx.service.store.kind,
      volatile: ctx.volatile,
      now: Date.now(),
      node: process.version,
      region: process.env.VERCEL_REGION ?? null,
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      storeMs,
    };
    // The connection check also asks whether updates get from the store back to this server.
    if (url.searchParams.get('deep') === '1') {
      if (!allow(ctx, `h:${clientKey(request)}`, 20, 60_000)) return failure('too_many_requests');
      try {
        body.echoMs = Math.round(await ctx.service.store.echo());
      } catch (error) {
        ctx.log('store echo failed', error);
        body.echoMs = null;
      }
    }
    return json(200, body);
  }

  if (parts.length === 3 && parts[1] === 'diag' && parts[2] === 'stream' && method === 'GET') {
    if (!allow(ctx, `d:${clientKey(request)}`, 30, 60_000)) return failure('too_many_requests');
    return diagStream(request, url);
  }

  if (parts[1] !== 'rooms') return failure('not_found');

  if (parts.length === 2 && method === 'POST') {
    if (!allow(ctx, `c:${clientKey(request)}`, 20, 600_000)) return failure('too_many_requests');
    const body = (await readJson(request)) as { name?: unknown };
    const created = await ctx.service.create(body?.name);
    const response: JoinResponse = { ok: true, ...created };
    return json(200, response);
  }

  const code = parseCode(parts[2]);
  if (!code) return failure('not_found');

  if (parts.length === 3 && method === 'GET') {
    if (!allow(ctx, `i:${clientKey(request)}`, 120, 60_000)) return failure('too_many_requests');
    const room = await ctx.service.info(code);
    if (!room) return failure('not_found');
    const response: InfoResponse = { ok: true, room };
    return json(200, response);
  }

  if (parts.length === 4 && parts[3] === 'join' && method === 'POST') {
    if (!allow(ctx, `j:${clientKey(request)}`, 60, 60_000)) return failure('too_many_requests');
    const body = (await readJson(request)) as { name?: unknown };
    const joined = await ctx.service.join(code, body?.name);
    const response: JoinResponse = { ok: true, ...joined };
    return json(200, response);
  }

  if (parts.length === 4 && parts[3] === 'actions' && method === 'POST') {
    const token = bearer(request);
    if (!token) return failure('unauthorized');
    if (!allow(ctx, `a:${token}`, 60, 10_000)) return failure('too_many_requests');
    const command = parseCommand(await readJson(request));
    if (!command) return failure('bad_request');
    const snapshot = await ctx.service.command(code, token, command);
    const response: CommandResponse = { ok: true, snapshot };
    return json(200, response);
  }

  if (parts.length === 4 && parts[3] === 'events' && method === 'GET') {
    const token = bearer(request);
    if (!token) return failure('unauthorized');
    if (!allow(ctx, `e:${token}`, 40, 60_000)) return failure('too_many_requests');
    return openEvents(request, ctx, code, token);
  }

  return failure('not_found');
}

export async function handleApi(request: Request, ctx: ApiContext): Promise<Response> {
  try {
    return await route(request, ctx);
  } catch (error) {
    if (error instanceof ApiError) return failure(error.code);
    ctx.log('request failed', error);
    return failure('server_error');
  }
}
