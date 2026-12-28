import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

test('the footer and About page link to the credits', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Credits' }).click();
  await expect(page.getByRole('row', { name: /Wiktionary/ })).toContainText('CC BY-SA');
  await page.goto('/about');
  await page.getByRole('link', { name: 'credits page' }).click();
  await expect(page.getByRole('heading', { name: 'Credits' })).toBeVisible();
});

test('/credits is accessible', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/credits');
  await expectNoA11yViolations(page);
  await expect(page.getByRole('row', { name: /Speech engine/ })).toContainText('GPL');
  await expect(page.getByRole('row', { name: /Common Voice/ })).toContainText('CC0');
  await expect(page.getByRole('row', { name: /Piper voices/ })).toContainText('fine-tuned');
  await shots(page, 'G12', 'credits');
  await shots(page, 'S01', 'credits');
  await shots(page, 'R07', 'credits');
});
