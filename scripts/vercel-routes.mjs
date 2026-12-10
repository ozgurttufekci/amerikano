/**
 * How a deployment on Vercel routes a request, in Vercel's Build Output
 * format.
 *
 * Two things about Vercel's router are easy to get wrong. Both were checked
 * against a real deployment:
 *
 *  - A pattern has to match the whole path. '^/assets/' matches '/assets/'
 *    and nothing else; it takes '^/assets/.*$' to match the files in it.
 *  - Headers set before `handle: 'filesystem'` go out with whatever answers
 *    the request. Headers that are only right for a file that exists belong
 *    after `handle: 'hit'`, with `important` so that they replace Vercel's
 *    own.
 */
export const routes = [
  {
    src: '^/(sw\\.js|manifest\\.webmanifest)$',
    headers: { 'cache-control': 'no-cache' },
    continue: true,
  },
  { handle: 'filesystem' },
  { src: '^/api(/.*)?$', dest: '/api' },
  // Everything else is a client-side route, except under /assets and /icons.
  // A file that is gone from there (an old build's script) has to be a 404,
  // not the app shell.
  { src: '^/(?!assets/|icons/).*$', dest: '/index.html' },
  { handle: 'hit' },
  // Files in /assets have a hash in their name, so they never change.
  {
    src: '^/assets/.*$',
    headers: { 'cache-control': 'public, max-age=31536000, immutable' },
    continue: true,
    important: true,
  },
];
