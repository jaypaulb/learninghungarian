import { existsSync } from 'node:fs';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

for (const path of ['/data', '/data/anki']) {
  test(`${path} is accessible`, { tag: '@a11y' }, async ({ page }) => {
    await page.goto(path);
    await expectNoA11yViolations(page);
  });

  test(`${path} offers credited text downloads within budget`, async ({ page, request }) => {
    const response = await page.goto(path);
    expect(response?.headers()['cache-control']).toContain('public');
    await expectWithinBudget(page);
    const files = await page.locator('main a[download]').evaluateAll((links) => links.map((a) => a.getAttribute('href')!));
    expect(files).toHaveLength(path === '/data' ? 4 : 9);
    expect(new Set(files).size).toBe(files.length);
    for (const file of files) {
      const res = await request.get(file);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-disposition']).toContain(`filename="${file.split('/').pop()}"`);
      expect(res.headers()['cache-control']).toContain('public');
      const body = await res.text();
      expect(body).toMatch(/CC BY|All rights reserved/);
      expect(body).not.toMatch(/\.mp3|\/audio\/|\[sound:/i);
    }
    await shots(page, 'X03', path.split('/').pop()!);
  });
}

test('unknown decks are unavailable and signed-in downloads stay private', async ({ request }) => {
  expect((await request.get('/data/anki/C1.txt')).status()).toBe(404);
  const res = await request.get('/data/anki/A1.txt', {
    headers: { 'X-Forwarded-User': `decks-${crypto.randomUUID()}@example.com` }
  });
  expect(res.headers()['cache-control']).toBe('private, no-store');
});

for (const [name, path] of [['lesson', '/learn/a1-accusative'], ['grammar', '/grammar/inessive']]) {
  test(`${name} prints a worksheet and separate answer key`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(path);
    const button = page.getByRole('button', { name: 'Print', exact: true });
    await expect(button).toBeVisible();
    await shots(page, 'X03', name);
    const heading = page.locator('main h1');
    const ink = await heading.evaluate((el) => getComputedStyle(el).color);
    await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark');
    await expect(heading).not.toHaveCSS('color', ink);
    await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
    await expect(heading).toHaveCSS('color', ink);
    await expect(page.locator('nav').first()).toHaveCSS('display', 'none');
    await expect(page.locator('nav:visible, button:visible, input:visible, select:visible')).toHaveCount(0);
    const key = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Answer key' }) });
    await expect(key).toBeVisible();
    await expect(key).toHaveCSS('break-before', 'page');
    const count = await key.locator('li').count();
    expect(count).toBeGreaterThan(0);
    await expect(page.locator('main ol:visible').first().locator('li')).toHaveCount(count);
    await expect(page.locator('main footer').last()).toContainText('https://magyarul.nyolc.cc' + path);
    await expect(page.locator('main footer').last()).toContainText('All rights reserved');
    const pdf = '../docs/screens/X03/lesson.pdf';
    if (name === 'lesson' && !existsSync(pdf)) {
      await page.pdf({ path: pdf, format: 'A4', margin: { top: '15mm', bottom: '15mm', left: '15mm', right: '15mm' } });
    }
  });
}
