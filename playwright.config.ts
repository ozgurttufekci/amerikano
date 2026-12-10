import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the production build (`npm run build`),
 * served by the standalone server with fast computer players and short
 * pauses. Set E2E_BASE_URL to test a server that is already running.
 *
 * Three servers are started. The main one cuts its event streams every few
 * seconds, so that every test also exercises the reconnection that happens
 * every 270 s in production. The second keeps its streams open, for the
 * tests that need a connection to stay as it is (`steadyUrl`). The third
 * deals the same cards in every game, for the tests that need a particular
 * hand (`seededUrl`).
 */

const port = Number(process.env.E2E_PORT ?? 4173);
const external = process.env.E2E_BASE_URL;

const quick = {
  AMK_BOT_MS: '40',
  AMK_STEAL_MS: '500',
  AMK_BREAK_MS: '4000',
  AMK_AWAY_MS: '1500',
  AMK_NO_RATE_LIMIT: '1',
};

/** The server whose event streams are not cut short; null when testing an external server. */
export const steadyUrl = external ? null : `http://127.0.0.1:${port + 1}`;

/**
 * The server with a fixed deal; null when testing an external server. With
 * this seed, the host of a two-player game that starts at round 13 is the
 * first who can finish from hand.
 */
export const seededUrl = external ? null : `http://127.0.0.1:${port + 2}`;
const SEED = '1';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: external ?? `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /phone\.spec\.ts/ },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /phone\.spec\.ts/ },
  ],
  webServer: external
    ? undefined
    : [
        {
          command: 'node dist-server/server.mjs',
          url: `http://127.0.0.1:${port}/api/health`,
          reuseExistingServer: !process.env.CI,
          env: { ...quick, PORT: String(port), AMK_STREAM_MAX_MS: '4000' },
        },
        {
          command: 'node dist-server/server.mjs',
          url: `http://127.0.0.1:${port + 1}/api/health`,
          reuseExistingServer: !process.env.CI,
          env: { ...quick, PORT: String(port + 1) },
        },
        {
          command: 'node dist-server/server.mjs',
          url: `http://127.0.0.1:${port + 2}/api/health`,
          reuseExistingServer: !process.env.CI,
          env: { ...quick, PORT: String(port + 2), AMK_SEED: SEED },
        },
      ],
});
