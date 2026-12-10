/**
 * Runs the Redis integration tests against a throwaway Redis in Docker.
 * Set REDIS_URL yourself to use an existing server instead.
 */

import { spawnSync } from 'node:child_process';

const run = (cmd, args, options = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...options });

let container = null;
let url = process.env.REDIS_URL;

if (!url) {
  const port = process.env.AMK_TEST_REDIS_PORT ?? '6390';
  const started = run('docker', [
    'run',
    '-d',
    '--rm',
    '-p',
    `127.0.0.1:${port}:6379`,
    'redis:7-alpine',
  ]);
  if (started.status !== 0) {
    console.error('Could not start Redis in Docker. Is Docker running?');
    console.error(started.stderr || started.error?.message || '');
    process.exit(1);
  }
  container = started.stdout.trim();
  url = `redis://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    if (run('docker', ['exec', container, 'redis-cli', 'ping']).stdout.trim() === 'PONG') break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const result = run('npx', ['vitest', 'run', 'tests/server/redis.test.ts'], {
  stdio: 'inherit',
  env: { ...process.env, REDIS_URL: url },
});

if (container) run('docker', ['stop', container]);
process.exit(result.status ?? 1);
