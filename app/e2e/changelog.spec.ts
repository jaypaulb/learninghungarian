import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { expectWithinBudget } from './helpers/perf';

const entries = parse(readFileSync('content/changelog.yaml', 'utf8'));

test('visitors can read every release and link to it', async ({ page }) => {
  await page.goto('/changelog');
  await expectWithinBudget(page);
  const articles = page.getByRole('article');
  await expect(articles).toHaveCount(entries.length);
  for (const [i, entry] of entries.entries()) {
    const article = articles.nth(i);
    await expect(article).toHaveId(`release-${entry.release}`);
    await expect(article.locator('time')).toHaveAttribute('datetime', entry.date);
    await expect(article.getByRole('link', { name: entry.title })).toHaveAttribute('href', `#release-${entry.release}`);
    await expect(article.getByRole('listitem')).toHaveText(entry.points);
  }
});

test('/changelog is accessible', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/changelog');
  await expectNoA11yViolations(page);
});

for (const day of [7, 8]) {
  test(`Today on day ${day} after the latest release`, async ({ page }) => {
    const latest = entries[0];
    const now = Date.parse(latest.date) + day * 864e5;
    // Today is rendered on the server, so fix the clock in this server process only.
    const site = await startApp({ NODE_OPTIONS: `--import=data:text/javascript,Date.now=()=>${now}` });
    try {
      await page.setExtraHTTPHeaders({ 'X-Forwarded-User': `news-${crypto.randomUUID()}@example.com` });
      await page.goto(site.url);
      await expect(page.getByRole('heading', { name: /Welcome back/ })).toBeVisible();
      const link = page.getByRole('link', { name: "What's new" });
      if (day === 7) {
        await link.click();
        await expect(page).toHaveURL(`${site.url}/changelog#release-${latest.release}`);
        await expect(page.locator(`#release-${latest.release} h2`)).toHaveText(latest.title);
      } else {
        await expect(link).toHaveCount(0);
      }
    } finally {
      site.app.kill();
    }
  });
}
