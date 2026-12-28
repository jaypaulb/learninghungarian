import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

test('device changes apply until a choice, which survives navigation and sign-in', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const menu = page.getByRole('combobox', { name: 'Theme' });
  const scheme = (value: string) => expect(page.locator('html')).toHaveCSS('color-scheme', value);
  await expect(menu).toHaveValue('device');
  await scheme('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await scheme('light');
  await menu.selectOption('dark');
  await scheme('dark');
  await page.setExtraHTTPHeaders({ 'X-Forwarded-User': `theme-${crypto.randomUUID()}@example.com` });
  await page.goto('/learn');
  await expect(menu).toHaveValue('dark');
  await scheme('dark');
  await menu.selectOption('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await scheme('light');
  await menu.selectOption('device');
  await scheme('dark');
  await page.goto('/');
  await expect(menu).toHaveValue('device');
  await scheme('dark');
});

const pages = {
  home: '/',
  learn: '/learn',
  lesson: '/learn/a1-alphabet',
  practice: '/practice',
  grammar: '/grammar',
  dictionary: '/dictionary',
  story: '/read/story-picture-test',
  login: '/login',
  offline: '/offline',
  more: '/more'
};

for (const [name, path] of Object.entries(pages)) {
  test(`theme on ${path}`, { tag: '@a11y' }, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    const picture = page.locator('#s1 img');
    if (name === 'story') {
      await expect(page.locator('[data-story-player]')).toBeVisible();
      await picture.scrollIntoViewIfNeeded();
    }
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator('html')).toHaveCSS('color-scheme', colorScheme);
      if (name === 'story') await expect(picture).toHaveCSS('filter', 'none');
      await shots(page, 'Z09', name + '-' + colorScheme, name === 'story' ? picture : undefined);
      if (colorScheme === 'dark') await expectNoA11yViolations(page);
    }
  });
}
