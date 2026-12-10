/**
 * Builds the pieces a server process needs, once, from the environment.
 *
 *   REDIS_URL or KV_URL   keep tables in Redis (set by the Upstash integration on Vercel)
 *   AMK_STREAM_MAX_MS     how long an event stream stays open (default 270 s)
 *   AMK_BOT_MS, AMK_STEAL_MS, AMK_BREAK_MS, AMK_AWAY_MS, AMK_SEED
 *                         timing and a fixed deal, for tests
 */

import type { GameConfig } from '../engine';
import type { ApiContext } from './http';
import { RoomHub, type Logger } from './hub';
import { RoomService } from './rooms';
import { MemoryStore, type RoomStore } from './store';

const log: Logger = (message, error) => {
  if (error === undefined) console.error(`[amerikano] ${message}`);
  else console.error(`[amerikano] ${message}`, error);
};

function number(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

async function build(): Promise<ApiContext> {
  const url = process.env.REDIS_URL || process.env.KV_URL || '';
  let store: RoomStore;
  if (url) {
    const { RedisStore } = await import('./redis-store');
    store = new RedisStore(url, log);
  } else {
    store = new MemoryStore();
  }

  const gameConfig: Partial<GameConfig> = {};
  const botMs = number('AMK_BOT_MS');
  const stealMs = number('AMK_STEAL_MS');
  const breakMs = number('AMK_BREAK_MS');
  if (botMs !== undefined) gameConfig.botMs = botMs;
  if (stealMs !== undefined) gameConfig.stealMs = stealMs;
  if (breakMs !== undefined) gameConfig.breakMs = breakMs;
  const seed = number('AMK_SEED');

  const streamMaxMs = number('AMK_STREAM_MAX_MS') ?? 270_000;
  const awayAfterMs = number('AMK_AWAY_MS');
  const service = new RoomService(store, {
    gameConfig,
    seed: seed === undefined ? null : [seed],
    leaseMs: streamMaxMs + 60_000,
    ...(awayAfterMs === undefined ? {} : { awayAfterMs }),
  });
  return {
    service,
    hub: new RoomHub(service, log),
    streamMaxMs,
    heartbeatMs: 15_000,
    rotateGraceMs: 1_500,
    // In memory, two instances would each have their own tables.
    volatile: store.kind === 'memory' && Boolean(process.env.VERCEL),
    rateLimit: process.env.AMK_NO_RATE_LIMIT !== '1',
    log,
  };
}

const slot = globalThis as typeof globalThis & { __amerikano?: Promise<ApiContext> };

/** The process-wide context. Kept on globalThis so that it survives module reloads in development. */
export function getContext(): Promise<ApiContext> {
  slot.__amerikano ??= build();
  return slot.__amerikano;
}
