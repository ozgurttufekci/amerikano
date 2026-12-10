/*
 * Service worker: makes Amerikano installable and lets it start without a
 * connection (to say that it needs one). It never touches /api, so game
 * traffic and the live event stream go straight to the network.
 *
 *   pages           network first; the cached shell when offline
 *   /assets/*       cache first: their names contain a hash of their content
 *   everything else network first, cache as a fallback
 */

const CACHE = 'amerikano-v1';
const SHELL = '/';
const MAX_ENTRIES = 80;

/** Caches the app shell and the files it loads, so that the next start can be offline. */
async function precache() {
  const cache = await caches.open(CACHE);
  const response = await fetch(SHELL, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Could not load the app shell: ${response.status}`);
  await cache.put(SHELL, response.clone());
  const html = await response.text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
  await cache.addAll([...new Set(assets), '/manifest.webmanifest', '/icon.svg']);
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

async function store(key, response) {
  if (!response.ok || response.type !== 'basic') return;
  const cache = await caches.open(CACHE);
  await cache.put(key, response);
  // Old builds leave files behind; drop the oldest once there are too many.
  const keys = await cache.keys();
  const shell = new URL(SHELL, self.location.origin).href;
  const extra = keys.filter((request) => request.url !== shell);
  for (const request of extra.slice(0, Math.max(0, extra.length - MAX_ENTRIES))) {
    await cache.delete(request);
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    // Every page is the same app shell.
    event.respondWith(
      fetch(request)
        .then((response) => {
          event.waitUntil(store(SHELL, response.clone()));
          return response;
        })
        .catch(async () => (await caches.match(SHELL)) ?? Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ??
          fetch(request).then((response) => {
            event.waitUntil(store(request, response.clone()));
            return response;
          }),
      ),
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        event.waitUntil(store(request, response.clone()));
        return response;
      })
      .catch(async () => (await caches.match(request)) ?? Response.error()),
  );
});
