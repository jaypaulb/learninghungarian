import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect } from './helpers/test';
import { startApp } from './helpers/app';

// Also in Firefox (playwright.config.ts), which decides differently what a service worker may answer.
test.use({ serviceWorkers: 'allow' });

test('recordings that another host serves are saved, and play when neither host can be reached', async ({ page }) => {
  const files = createServer((req, res) => {
    const body = readFileSync(new URL(`../static${req.url}`, import.meta.url));
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'access-control-allow-origin': '*' }).end(body);
  });
  await new Promise<void>((resolve) => files.listen(0, 'localhost', resolve));
  const host = `http://localhost:${(files.address() as AddressInfo).port}`;
  const { url, app } = await startApp({ PUBLIC_AUDIO_BASE_URL: host });
  const stop = () => {
    app.kill();
    files.closeAllConnections();
    files.close();
  };
  try {
    await page.goto(`${url}/read/story-reader-test`);
    await page.getByRole('button', { name: 'Save for offline' }).click();
    await expect(page.getByRole('button', { name: '✓ Saved for offline' })).toBeVisible({ timeout: 40_000 });
    const kept = await page.evaluate(async () => (await (await caches.open('lh-files')).keys()).map((r) => r.url));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every((file) => file.startsWith(`${host}/audio/f/`))).toBe(true);
    expect(kept.every((file) => /\.mp3\?v=[a-f0-9]{12}-[a-f0-9]{12}$/.test(file))).toBe(true);
    // Really gone, because Playwright's offline mode does not reach Firefox's service worker.
    stop();
    await expect.poll(() => fetch(`${url}/health`).then(() => 'reached', () => 'gone')).toBe('gone');
    await page.goto(`${url}/read/story-reader-test`);
    await expect(page.getByRole('button', { name: '✓ Saved for offline' })).toBeVisible();
    await page.getByRole('button', { name: 'Play sentence 1', exact: true }).click();
    await expect.poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0.2);
    await page.goto(`${url}/read/story-reader-test/dictation`);
    await page.getByRole('button', { name: 'Play the sentence' }).click();
    await expect.poll(() => page.locator('audio').evaluate((a: HTMLAudioElement) => a.currentTime)).toBeGreaterThan(0.2);
  } finally {
    stop();
  }
});

test('a saved dictation review plays its versioned clip with the server stopped', async ({ page }) => {
  const { url, app } = await startApp({ PUBLIC_FEATURES: 'offline,offline-reviews' });
  try {
    await page.goto(`${url}/signup`);
    await page.getByLabel('Email').fill(`review-audio-${crypto.randomUUID()}@example.com`);
    await page.getByLabel('Password').fill('correct horse battery');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.waitForURL('**/learn');
    expect((await page.request.post(`${url}/api/attempts`, { data: { exerciseId: 'a1-alphabet-ex10', result: 'wrong' } })).ok()).toBe(true);
    await page.goto(`${url}/review`);
    await page.getByRole('button', { name: 'Save for offline' }).click();
    await expect(page.getByRole('button', { name: '✓ Saved for offline' })).toBeVisible();
    app.kill();
    await expect.poll(() => fetch(`${url}/health`).then(() => false, () => true)).toBe(true);
    await page.goto(`${url}/review`);
    const card = page.getByTestId('review-dictation');
    const clip = card.locator('audio');
    await expect(clip).toHaveAttribute('src', /\.mp3\?v=[a-f0-9-]+$/);
    await card.getByRole('button', { name: 'Hear the word' }).click();
    await expect.poll(() => clip.evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0);
  } finally {
    app.kill();
  }
});
