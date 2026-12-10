/**
 * Runs the Redis integration tests against a throwaway Redis in Docker.
 * Set REDIS_URL yourself to use an existing server instead; the tests empty
 * the database they are given, so never point this at one that is in use.
 */

import { spawnSync } from 'node:child_process';

const run = (cmd, args, options = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...options });

let container = null;
let url = process.env.REDIS_URL;

const stop = () => {
  if (container) run('docker', ['stop', container]);
  container = null;
};

if (!url) {
  // Docker picks a free port, so this never collides with anything else on the machine.
  const started = run('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::6379', 'redis:7-alpine']);
  if (started.status !== 0) {
    console.error('Could not start Redis in Docker. Is Docker running?');
    console.error(started.stderr || started.error?.message || '');
    process.exit(1);
  }
  container = started.stdout.trim();
  process.on('SIGINT', () => {
    stop();
    process.exit(130);
  });
  const mapped = run('docker', ['port', container, '6379/tcp']).stdout.trim().split('\n')[0];
  const port = mapped.slice(mapped.lastIndexOf(':') + 1);
  if (!/^\d+$/.test(port)) {
    console.error(`Could not find the port of the Redis container: ${mapped}`);
    stop();
    process.exit(1);
  }
  url = `redis://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    if (run('docker', ['exec', container, 'redis-cli', 'ping']).stdout.trim() === 'PONG') break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

let result;
try {
  result = run('npx', ['vitest', 'run', 'tests/server/redis.test.ts'], {
    stdio: 'inherit',
    env: { ...process.env, REDIS_URL: url },
  });
} finally {
  stop();
}
process.exit(result.status ?? 1);
