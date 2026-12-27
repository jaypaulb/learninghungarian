import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  // Playwright's default, half the cores, makes tests time out when several worktrees run at once.
  // More than 4 saves no time even on an idle 24-core machine.
  workers: Number(process.env.LH_E2E_WORKERS || 4),
  use: {
    baseURL: process.env.SMOKE_BASE_URL ?? 'http://localhost:3000',
    // Tests must never play sound on the machine that runs them. Each browser ignores the other's setting.
    launchOptions: {
      args: ['--mute-audio'],
      firefoxUserPrefs: { 'media.volume_scale': '0.0' }
    }
  }
});
