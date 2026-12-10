/** Installable-app plumbing: the service worker, the install prompt, and online state. */

import { useEffect, useState, useSyncExternalStore } from 'react';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}

let pending: InstallEvent | null = null;
const listeners = new Set<() => void>();

export function setUpPwa(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    pending = event as InstallEvent;
    for (const listener of listeners) listener();
  });
  window.addEventListener('appinstalled', () => {
    pending = null;
    for (const listener of listeners) listener();
  });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    });
  }
}

/** A function that shows the browser's install prompt, or null when it is not on offer. */
export function useInstallPrompt(): (() => void) | null {
  const [available, setAvailable] = useState(pending !== null);
  useEffect(() => {
    const update = (): void => setAvailable(pending !== null);
    listeners.add(update);
    update();
    return () => {
      listeners.delete(update);
    };
  }, []);
  if (!available) return null;
  return () => {
    const event = pending;
    pending = null;
    setAvailable(false);
    void event?.prompt();
  };
}

function subscribeOnline(listener: () => void): () => void {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine);
}
