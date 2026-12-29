import { expect, test } from './helpers/test';
import { startApp } from './helpers/app';
import { FLIP_EXERCISE } from './helpers/review';
import { shots } from './helpers/screens';
import { expectNoA11yViolations } from './helpers/a11y';

test.use({ serviceWorkers: 'allow' });

test('save, grade, reopen and sync a review without losing a typed answer', async ({ page, context }) => {
  const { url, app } = await startApp({ PUBLIC_FEATURES: 'offline,offline-reviews' });
  try {
    await page.goto(`${url}/signup`);
    await page.getByLabel('Email').fill(`offline-${crypto.randomUUID()}@example.com`);
    await page.getByLabel('Password').fill('correct horse battery');
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.waitForURL('**/learn');
    for (const exerciseId of [FLIP_EXERCISE, 'a1-alphabet-ex10']) {
      expect((await page.request.post(`${url}/api/attempts`, { data: { exerciseId, result: 'wrong' } })).ok()).toBe(true);
    }
    await page.goto(`${url}/review`);
    await page.getByRole('button', { name: 'Save for offline' }).click();
    await expect(page.getByRole('button', { name: '✓ Saved for offline' })).toBeVisible();
    await context.setOffline(true);
    await page.goto(`${url}/review`);
    await expect(page.getByTestId('offline-mark')).toBeVisible();
    await page.getByRole('button', { name: 'flip review card' }).click();
    await expect(page.getByRole('button', { name: 'Knew it' })).toBeVisible();
    await shots(page, 'Z11', 'review');
    await page.getByRole('button', { name: 'Knew it' }).click();
    await page.getByLabel('What you heard').fill('nyolc');
    await page.getByRole('button', { name: 'Check' }).click();
    await expect(page.getByTestId('feedback')).not.toBeEmpty();
    // The write is not waited for by the page, and a page that is left takes an unfinished one with it.
    await expect.poll(() => page.evaluate(() => new Promise<number>((resolve, reject) => {
      const open = indexedDB.open('lh-offline', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const asked = open.result.transaction('events').objectStore('events').count();
        asked.onsuccess = () => { open.result.close(); resolve(asked.result); };
      };
    }))).toBe(2);
    await page.goto(`${url}/offline`);
    await expect(page.getByTestId('unsent')).toContainText('2 things');
    await page.goto(`${url}/review`);
    await expect(page.getByTestId('review-done')).toBeVisible();
    await context.setOffline(false);
    await expect.poll(async () => (await (await page.request.get(`${url}/account/export`)).json()).reviewLog.length).toBe(4);
    await page.goto(`${url}/review`);
    await expect(page.getByTestId('review-done')).toBeVisible();
  } finally {
    app.kill();
  }
});

test('offline review help is only shown with both switches on', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/help');
  const heading = page.getByRole('heading', { name: 'Offline reviews' });
  await expect(heading).toHaveCount(0);
  const { url, app } = await startApp({ PUBLIC_FEATURES: 'offline,offline-reviews' });
  try {
    await page.goto(`${url}/help#offline-reviews`);
    await expect(heading).toBeVisible();
    await shots(page, 'Z11', 'help', heading);
    await expectNoA11yViolations(page);
  } finally {
    app.kill();
  }
});
