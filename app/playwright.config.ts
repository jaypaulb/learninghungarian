import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: process.env.SMOKE_BASE_URL ?? 'http://localhost:3000',
    // Tests must never play sound on the machine that runs them. Each browser ignores the other's setting.
    launchOptions: {
      args: ['--mute-audio'],
      firefoxUserPrefs: { 'media.volume_scale': '0.0' }
    }
  }
});
