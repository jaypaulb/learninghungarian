import { startApp } from './app';
import { test } from './test';

// Before the listed exam dates. Midnight, Monday and a new month cannot split setup from assertions.
export const now = Date.parse('2026-12-15T12:00:00Z');
export const fixedDate = { NODE_OPTIONS: '--import=./e2e/fixtures/fixed-date.mjs', TEST_NOW: String(now) };

export const sameDay = test.extend({
  baseURL: async ({}, use) => {
    const site = await startApp(fixedDate);
    try {
      await use(site.url);
    } finally {
      site.app.kill();
    }
  }
});
