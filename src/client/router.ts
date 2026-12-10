/** A very small path router on the History API. */

import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}

export function usePath(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (path === window.location.pathname) return;
  if (options.replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  window.scrollTo(0, 0);
  notify();
}

export type Route =
  | { name: 'home' }
  | { name: 'table'; code: string }
  | { name: 'rules' }
  | { name: 'diag' }
  | { name: 'unknown' };

export function matchRoute(path: string): Route {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return { name: 'home' };
  if (parts.length === 2 && parts[0] === 't')
    return { name: 'table', code: parts[1].toUpperCase() };
  if (parts.length === 1 && parts[0] === 'rules') return { name: 'rules' };
  if (parts.length === 1 && parts[0] === 'diag') return { name: 'diag' };
  return { name: 'unknown' };
}
