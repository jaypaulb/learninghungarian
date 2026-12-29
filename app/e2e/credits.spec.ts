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
  await expect(page.getByRole('row', { name: /Common Voice/ })).toContainText('CC0');
  const speech = page.getByRole('row', { name: /ElevenLabs/ });
  await expect(speech).toContainText('spoken replies');
  await expect(page.getByText(/reserves all rights to the original course content/)).toContainText('must not use the ElevenLabs clips to train a model');
  await shots(page, 'G16', 'credits');
  await shots(page, '336', 'credits', speech);
  await shots(page, 'G12', 'credits');
  await shots(page, 'S01', 'credits');
  await shots(page, 'W03', 'credits');
  const tatoeba = page.getByRole('row', { name: /Tatoeba/ });
  await expect(tatoeba.getByRole('link', { name: /CC BY 2.0 FR/ })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/2.0/fr/');
  await shots(page, 'W07', 'credits');
  await expect(page.getByRole('row', { name: /OpenAI.*Codex/ })).toContainText('OpenAI terms of use');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await shots(page, 'R07', 'credits');
});

test('the licence text of the Inter font can be read from the credits', async ({ page }) => {
  await page.goto('/credits');
  const link = page.getByRole('row', { name: 'Inter typeface' }).getByRole('link', { name: 'SIL Open Font Licence 1.1' });
  const answer = await page.request.get((await link.getAttribute('href'))!);
  expect(answer.status()).toBe(200);
  expect(await answer.text()).toContain('SIL OPEN FONT LICENSE Version 1.1');
});
