import { defineConfig } from '@playwright/test';

export default defineConfig({
  globalSetup: './scripts/test-temp.mjs',
  testDir: './e2e',
  // Playwright's default, half the cores, makes tests time out when several worktrees run at once.
  // More than 4 saves no time even on an idle 24-core machine.
  workers: Number(process.env.LH_E2E_WORKERS || 4),
  // Twice and three times Playwright's defaults: at a load of 98 on 24 cores, correct tests needed
  // over 30 s in all and over 5 s for one answer. Only a failing test ever waits this long.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // Every spec runs in Chromium. Firefox runs only what depends on how a browser plays sound, and the tests
  // of whose saved page is shown and in which language: a worker there once took the last account for the one signed in.
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' }, testMatch: ['story-audio.spec.ts', 'offline-audio.spec.ts'] },
    { name: 'firefox-account', use: { browserName: 'firefox' }, testMatch: 'offline.spec.ts', grep: /an account that (signs in while the site is slow|changes its language)|the list of saved pages goes|a saved review and its queued grade/ }
  ],
  use: {
    baseURL: process.env.SMOKE_BASE_URL ?? 'http://localhost:3000',
    // No service worker, so that no page of a test ever comes from a cache. The offline specs
    // and one test of help.spec.ts allow it.
    serviceWorkers: 'block',
    // Tests must never play sound on the machine that runs them. Each browser ignores the other's setting.
    // --mute-audio alone still opens a sound device and keeps its time: a null device ends a clip at once.
    // Firefox needs helpers/test.ts as well.
    launchOptions: {
      args: ['--mute-audio', '--disable-audio-output'],
      firefoxUserPrefs: { 'media.volume_scale': '0.0' }
    }
  }
});
