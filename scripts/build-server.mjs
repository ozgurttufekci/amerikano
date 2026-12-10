/**
 * Builds the server after `vite build` has produced the client in dist/:
 *
 *   dist-server/server.mjs   a standalone Node server (`npm start`)
 *   .vercel/output/          the deployment for Vercel, in its Build Output
 *                            format: the client as static files and the API
 *                            as one Node function
 */

import { build } from 'esbuild';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';

// Bundled CommonJS dependencies still call require() for Node built-ins.
const banner = {
  js: [
    "import { createRequire as __amkCreateRequire } from 'node:module';",
    'const require = __amkCreateRequire(import.meta.url);',
  ].join('\n'),
};

const common = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  banner,
  legalComments: 'none',
  logLevel: 'warning',
};

await build({ ...common, entryPoints: ['src/server/main.ts'], outfile: 'dist-server/server.mjs' });

const out = '.vercel/output';
const fn = `${out}/functions/api.func`;
await rm(out, { recursive: true, force: true });
await mkdir(fn, { recursive: true });
await cp('dist', `${out}/static`, { recursive: true });
await build({ ...common, entryPoints: ['src/server/vercel.ts'], outfile: `${fn}/index.mjs` });

await writeFile(
  `${fn}/.vc-config.json`,
  JSON.stringify(
    {
      runtime: 'nodejs24.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
      // The longest a function may run on the Hobby plan. Event streams close
      // themselves before this and the client reconnects.
      maxDuration: 300,
    },
    null,
    2,
  ),
);

await writeFile(
  `${out}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        {
          src: '^/assets/(.*)$',
          headers: { 'cache-control': 'public, max-age=31536000, immutable' },
          continue: true,
        },
        {
          src: '^/(sw\\.js|manifest\\.webmanifest)$',
          headers: { 'cache-control': 'no-cache' },
          continue: true,
        },
        { handle: 'filesystem' },
        // A file that is gone (an old build's asset) is a 404, not the app shell.
        { src: '^/(assets|icons)/', status: 404 },
        { src: '^/api(/.*)?$', dest: '/api' },
        // Everything else is a client-side route.
        { src: '^/(.*)$', dest: '/index.html' },
      ],
    },
    null,
    2,
  ),
);

console.log('Built dist-server/server.mjs and .vercel/output');
