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
  await shots(page, 'W03', 'credits');
  const tatoeba = page.getByRole('row', { name: /Tatoeba/ });
  await expect(tatoeba.getByRole('link', { name: /CC BY 2.0 FR/ })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/2.0/fr/');
  await shots(page, 'W07', 'credits');
  await expect(page.getByRole('row', { name: /FLUX/ })).toContainText('Apache 2.0');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); // the new row is the second to last
  await shots(page, 'R07', 'credits');
  await tatoeba.scrollIntoViewIfNeeded();
  await page.screenshot({ path: '../docs/screens/W07/credits-row-390.png' });
});
