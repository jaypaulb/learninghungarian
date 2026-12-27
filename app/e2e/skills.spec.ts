import { test, expect } from './helpers/test';
import { shots } from './helpers/screens';

test('/about says that skill scores are stored', async ({ page }) => {
  await page.goto('/about');
  await expect(page.getByText('A score for each grammar point and topic')).toBeVisible();
  await page.getByText('A score for each grammar point and topic').scrollIntoViewIfNeeded();
  await shots(page, 'P02', 'about');
});
