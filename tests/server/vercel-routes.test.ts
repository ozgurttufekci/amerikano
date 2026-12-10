import { describe, expect, it } from 'vitest';
import { routes, type VercelRoute } from '../../scripts/vercel-routes.mjs';

/** What a deployment contains: the built client and the API function. */
const FILES = new Set([
  '/index.html',
  '/sw.js',
  '/manifest.webmanifest',
  '/assets/index-abc123.js',
  '/icons/icon-192.png',
]);
const FUNCTIONS = new Set(['/api']);

interface Served {
  status: number;
  target: string | null;
  headers: Record<string, string>;
}

/** The routes of one phase: from its `handle` entry (or the start) to the next one. */
function phase(name: VercelRoute['handle'] | null): VercelRoute[] {
  const start = name === null ? 0 : routes.findIndex((route) => route.handle === name) + 1;
  if (name !== null && start === 0) return [];
  const length = routes.slice(start).findIndex((route) => route.handle !== undefined);
  return routes.slice(start, length === -1 ? undefined : start + length);
}

/**
 * Only as much of Vercel's router as the table uses, as it was seen to behave
 * on a deployment. A pattern has to match the whole path. Routes before
 * `filesystem` see every request, the ones after it see a request that is
 * neither a file nor a function, and the ones after `hit` add their headers
 * once something was found.
 */
function serve(path: string): Served {
  const matches = (route: VercelRoute, at: string): boolean =>
    route.src !== undefined && new RegExp(`^(?:${route.src})$`).test(at);
  const exists = (at: string): boolean => FILES.has(at) || FUNCTIONS.has(at);
  const headers: Record<string, string> = {};

  for (const route of phase(null)) {
    if (matches(route, path)) Object.assign(headers, route.headers);
  }

  let target = exists(path) ? path : null;
  if (target === null) {
    const fallback = phase('filesystem').find((route) => matches(route, path));
    if (fallback?.dest && exists(fallback.dest)) target = fallback.dest;
  }
  if (target === null) return { status: 404, target, headers };

  for (const route of phase('hit')) {
    if (matches(route, target)) Object.assign(headers, route.headers);
  }
  return { status: 200, target, headers };
}

describe('the Vercel route table', () => {
  it('gives the long cache to files in /assets, and only to those', () => {
    const script = serve('/assets/index-abc123.js');
    expect(script.target).toBe('/assets/index-abc123.js');
    expect(script.headers['cache-control']).toContain('immutable');
    expect(serve('/icons/icon-192.png').headers).toEqual({});
    expect(serve('/sw.js').headers).toEqual({ 'cache-control': 'no-cache' });
  });

  it('answers 404 for a file that is gone, without the long cache', () => {
    for (const path of ['/assets/index-old999.js', '/icons/gone.png']) {
      expect(serve(path)).toEqual({ status: 404, target: null, headers: {} });
    }
  });

  it('sends the API to the function and every other path to the app', () => {
    for (const path of ['/api', '/api/health', '/api/rooms/BCDF/events']) {
      expect(serve(path).target).toBe('/api');
    }
    for (const path of ['/', '/t/BCDF', '/rules', '/assetsx']) {
      expect(serve(path)).toEqual({ status: 200, target: '/index.html', headers: {} });
    }
  });
});
