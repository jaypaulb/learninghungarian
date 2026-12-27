import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

test('the credits page is linked from the footer and names the language tools', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Credits' }).click();
  await expect(page.getByRole('heading', { name: 'Credits' })).toBeVisible();
  const main = page.getByRole('main');
  await expect(main.getByRole('listitem').filter({ hasText: 'HuSpaCy' })).toContainText('CC BY-SA 4.0');
  await expect(main.getByRole('listitem').filter({ hasText: 'hunspell-hu' })).toBeVisible();
  await shots(page, 'W01', 'credits');
});

test('/credits is accessible', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/credits');
  await expectNoA11yViolations(page);
});
