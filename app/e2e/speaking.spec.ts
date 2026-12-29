import { startApp } from './helpers/app';
import { shots } from './helpers/screens';
import { test, expect } from './helpers/test';

// Fake mic (silence) + mock STT on the local stack. The mock provider
// returns MOCK_TRANSCRIPT unless the request carries mockTranscript — the
// component doesn't send one, so this exercises the WRONG path end-to-end;
// the API contract test covers the correct path.
test.use({
  extraHTTPHeaders: { 'X-Forwarded-User': `e2e-speak-${crypto.randomUUID()}@example.com` },
  // launchOptions here replace the ones in playwright.config.ts, so the two for sound are repeated.
  launchOptions: { args: ['--mute-audio', '--disable-audio-output', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }
});

test('speaking exercise records, uploads, and grades', async ({ page }) => {
  await page.goto('/learn/a1-alphabet');
  const ex = page.locator('[data-exercise-id="a1-alphabet-ex10"]');
  await expect(ex).toContainText('Say it out loud');
  await ex.getByTestId('record').click();
  await page.waitForTimeout(700); // capture some fake-mic audio
  await ex.getByTestId('stop').click();
  await expect(ex.getByTestId('feedback')).toBeVisible({ timeout: 15000 });
  await expect(ex).toContainText('I heard:');
  await expect(ex).toContainText('MOCK_TRANSCRIPT'); // wrong-path transcript shown honestly
});

test('speech api grades correct pronunciation via mock pass-through', async ({ request, baseURL }) => {
  const res = await request.post('/api/speech', {
    headers: { Origin: baseURL! },
    multipart: {
      audio: { name: 'speech.webm', mimeType: 'audio/webm', buffer: Buffer.from([1, 2, 3]) },
      exerciseId: 'a1-alphabet-ex10',
      mockTranscript: 'Nyolc, kilenc, tíz.'
    }
  });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.result).toBe('correct');
  expect(body.provider).toBe('mock');
});

test('speech api accent-classifies near misses', async ({ request, baseURL }) => {
  const res = await request.post('/api/speech', {
    headers: { Origin: baseURL! },
    multipart: {
      audio: { name: 'speech.webm', mimeType: 'audio/webm', buffer: Buffer.from([1, 2, 3]) },
      exerciseId: 'a1-numbers-ex10',
      mockTranscript: 'Harom kavet kerek.'
    }
  });
  const body = await res.json();
  expect(body.result).toBe('accent'); // harom vs három
});

test('speech api ignores punctuation the transcript adds inside a sentence', async ({ request, baseURL }) => {
  const res = await request.post('/api/speech', {
    headers: { Origin: baseURL! },
    multipart: {
      audio: { name: 'speech.webm', mimeType: 'audio/webm', buffer: Buffer.from([1, 2, 3]) },
      exerciseId: 'a1-numbers-ex10',
      mockTranscript: 'Három, kávét kérek!'
    }
  });
  const body = await res.json();
  expect(body.result).toBe('correct');
  expect(body.transcript).toBe('Három, kávét kérek!'); // shown to the learner as heard
});

for (const provider of ['whisper', 'elevenlabs']) {
  test(`recording privacy on About and Help with ${provider}`, async ({ page }) => {
    const { app, url } = await startApp({
      STT_PROVIDER: provider, STT_BASE_URL: 'http://localhost', ELEVENLABS_API_KEY: 'test-only', STT_MONTHLY_SECONDS: '1'
    });
    try {
      for (const path of ['about', 'help']) {
        await page.goto(`${url}/${path}`);
        const notice = page.getByText('We send your recording to ElevenLabs to turn it into text and do not keep it.');
        if (provider === 'elevenlabs') {
          await expect(notice).toHaveCount(2); // About: lessons and mock exams. Help: speaking and the mock exam's speaking part.
          await expect(notice.first()).toBeVisible();
          await expect(page.getByText('text on this site’s own server')).toHaveCount(0);
          if (path === 'help') await shots(page, '419', 'privacy', notice.first());
        } else {
          await expect(notice).toHaveCount(0);
          if (path === 'about') {
            await expect(page.getByText('text on this site’s own server')).toBeVisible();
            await expect(page.getByText('speech model running on this site’s own server')).toBeVisible();
          }
        }
      }
    } finally {
      app.kill();
    }
  });
}

for (const [name, status, message] of [
  ['limit', 503, 'Speech checking is unavailable right now.'],
  ['daily-limit', 429, "You have used today's speech checking. It comes back tomorrow."]
] as const) {
  test(`speech checking refused at the ${name}`, async ({ page }) => {
    const { app, url } = await startApp({
      STT_PROVIDER: 'elevenlabs', ELEVENLABS_API_KEY: 'test-only',
      STT_MONTHLY_SECONDS: status === 429 ? '1' : '0', STT_DAILY_SECONDS_PER_LEARNER: '1'
    });
    try {
      // A two-second chunk exceeds both one-second limits. The daily refusal must come first.
      await page.addInitScript(() => {
        const start = MediaRecorder.prototype.start;
        MediaRecorder.prototype.start = function () {
          this.addEventListener('dataavailable', (event) => {
            if (event.data.size) document.body.dataset.recorded = 'yes';
          });
          start.call(this, 2000);
        };
      });
      await page.goto(`${url}/learn/a1-alphabet`);
      const ex = page.locator('[data-exercise-id="a1-alphabet-ex10"]');
      await ex.getByTestId('record').click();
      await expect(page.locator('body')).toHaveAttribute('data-recorded', 'yes');
      const response = page.waitForResponse((r) => r.url().endsWith('/api/speech'));
      await ex.getByTestId('stop').press('Space');
      expect((await response).status()).toBe(status);
      const unavailable = ex.locator('[aria-live="polite"]').getByText(message);
      await expect(unavailable).toBeVisible();
      await expect(ex.getByTestId('record')).toBeFocused();
      await shots(page, '419', name, unavailable);
      await page.keyboard.press('Enter');
      await expect(ex.getByTestId('stop')).toBeFocused();
    } finally {
      app.kill();
    }
  });
}
