import { execFileSync } from 'node:child_process';
import pg from 'pg';
import type { Page } from '@playwright/test';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';
import { startApp } from './helpers/app';
import { rightAnswer } from './helpers/drill';

// A new address on every run: the database keeps what earlier runs did.
test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-word-${crypto.randomUUID()}@example.com` } });

const popover = (page: Page) => page.getByTestId('word-popover');
/** A tappable word, by its exact spelling. */
const word = (page: Page, text: string) => page.locator('[data-at]').getByText(text, { exact: true }).first();
const keyboardSwitch = (page: Page) => page.getByRole('switch', { name: 'Look up words with the keyboard' });

/** Every element the Tab key stops at, from the top of the page until it comes round again. */
async function tabStops(page: Page) {
  const stops: string[] = [];
  for (;;) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement;
      if (e === document.body || e.dataset.seen) return null;
      e.dataset.seen = '1';
      return e.getAttribute('aria-label') || e.innerText || e.tagName;
    });
    if (stop === null) return stops;
    stops.push(stop.trim());
  }
}
// The button that saves a page is no tab stop until the browser's store has answered: count after that.
const saveReady = (page: Page) => expect(page.getByTestId('save-offline').getByRole('button').first()).toBeEnabled();
const lookups = (page: Page) => {
  const sent: string[] = [];
  page.on('request', (r) => void (new URL(r.url()).pathname === '/api/word' && sent.push(r.url())));
  return sent;
};

test.describe('above the bottom bars', () => {
  test.use({ hasTouch: true });

  for (const width of [390, 1280]) {
    test(`a tapped word stays clear of the player and menu at ${width}px`, async ({ page }) => {
      const height = width === 390 ? 844 : 800;
      await page.setViewportSize({ width, height });
      for (const story of [true, false]) {
        for (const position of [0.1, 0.5, 0.9]) {
          await page.goto(story ? '/read/story-a-kulcs' : '/learn/a1-vowel-harmony');
          if (story) await page.getByRole('button', { name: 'Tap for help' }).click();
          const button = word(page, story ? 'kulcs' : 'házban');
          const bar = page.locator(story ? '[data-story-player]' : 'nav[aria-label="Main"]:visible');
          const floor = story || width === 390 ? await bar.evaluate((e) => e.getBoundingClientRect().top) : height;
          await button.evaluate((e, y) => window.scrollBy(0, e.getBoundingClientRect().top - y), floor * position);
          await button.tap();
          const box = popover(page);
          const link = box.getByRole('link', { name: 'Dictionary page' }).first();
          await expect(link).toBeVisible();
          await expect(box).toBeFocused();
          const bounds = await box.evaluate((e) => e.getBoundingClientRect().toJSON());
          expect(bounds.top).toBeGreaterThanOrEqual(0);
          expect(bounds.bottom).toBeLessThanOrEqual(floor);
          await link.tap();
          await expect(page).toHaveURL(/\/dictionary\//);
        }
      }
    });
  }
});

test('a tapped word shows its meaning, endings and level; Escape closes it', { tag: '@a11y' }, async ({ page }) => {
  const sent = lookups(page);
  await page.goto('/learn/a1-vowel-harmony');
  const button = word(page, 'házban');
  await button.hover();
  expect(sent).toEqual([]); // nothing is asked before a tap

  await button.click();
  await expect(popover(page)).toContainText('house');
  await expect(popover(page).getByTestId('parts')).toHaveText('ház·ban');
  await expect(popover(page)).toContainText('our estimate');
  await expect(popover(page)).not.toContainText('Worked out automatically');
  await expectNoA11yViolations(page);
  await shots(page, 'W06', 'certain', button);

  await page.keyboard.press('Escape');
  await expect(popover(page)).toHaveCount(0);
  await expect(button).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button).not.toHaveAttribute('tabindex');
});

test('with the switch on it works with the keyboard alone, and the choice is remembered', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  const button = word(page, 'kertben');
  await expect(button).not.toHaveAttribute('role');
  await keyboardSwitch(page).focus();
  await page.keyboard.press('Space');
  await expect(keyboardSwitch(page)).toBeChecked();
  await page.reload();
  await waitForHydration(page);
  await expect(page.getByRole('button', { name: 'kertben', exact: true })).toBeVisible();
  await expectNoA11yViolations(page);
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(popover(page)).toContainText('garden');
  await shots(page, 'W06', 'keyboard', button);
  await expect(page.getByRole('dialog', { name: 'About the word kertben' })).toBeFocused();
  await expect(popover(page)).toContainText('garden');
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  await page.keyboard.press('Space');
  await expect(popover(page)).toBeVisible();
  await expectNoA11yViolations(page);
});

test('one popover at a time, one request a tap, and the same word is not asked twice', async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  const sent = lookups(page);
  await word(page, 'házban').click();
  await expect(popover(page)).toContainText('house');
  await word(page, 'kertben').click();
  await expect(popover(page)).toHaveCount(1);
  await expect(popover(page)).toContainText('garden');
  await word(page, 'házban').click();
  await expect(popover(page)).toContainText('house');
  expect(sent).toHaveLength(2);

  // Click beside the word. Scrolling to the heading can dismiss it before the click.
  await page.locator('p[lang="hu"]').filter({ has: word(page, 'házban') }).click();
  await expect(popover(page)).toHaveCount(0);
  await expect(word(page, 'házban')).toBeFocused();
});

test('a request in flight is abandoned when another word is tapped', async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  await page.route('**/api/word?form=h%C3%A1zban*', () => {}); // never answered
  const failed: string[] = [];
  page.on('requestfailed', (r) => failed.push(r.url()));
  await word(page, 'házban').click();
  await expect(popover(page)).toContainText('Looking up');
  await word(page, 'kertben').click();
  await expect(popover(page)).toContainText('garden');
  await expect.poll(() => failed.filter((u) => u.includes('/api/word'))).toHaveLength(1);
});

test('a spelling with several readings says so and keeps the others one tap away', async ({ page }) => {
  await page.goto('/learn/a1-pronouns-questions');
  await word(page, 'Ki').click();
  await expect(popover(page).getByTestId('doubt')).toContainText('Worked out automatically. This spelling can be read in more than one way.');
  const readings = popover(page).locator('details');
  expect(await readings.count()).toBeGreaterThan(1);
  await expect(readings.first()).toHaveAttribute('open', '');
  await expect(readings.nth(1)).not.toHaveAttribute('open', '');
  await readings.nth(1).locator('summary').click();
  await expect(readings.nth(1)).toHaveAttribute('open', '');
  await expect(popover(page)).toBeVisible();
});

test('a reading the language model chose is worded as a guess', async ({ page }) => {
  // The tests' stand-in for the language service chooses nothing, so the server's answer is marked here.
  await page.route('**/api/word*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), chosenByModel: true } });
  });
  await page.goto('/learn/a1-numbers');
  const button = word(page, 'vagy');
  await button.click();
  await expect(popover(page).getByTestId('doubt')).toContainText('Probably the first reading below');
  expect(await popover(page).locator('details').count()).toBeGreaterThan(1);
  await shots(page, 'W06', 'suggested', button);
});

test('a form with an owner and a case ending is worked out, not certain', async ({ page }) => {
  await page.goto('/learn/b1-possession-with-cases');
  const button = word(page, 'lakásomban');
  await button.click();
  await expect(popover(page).getByTestId('doubt')).toContainText('Worked out automatically');
  await expect(popover(page)).toContainText('Worked out from the form with an owner and a case ending.');
  await shots(page, 'W06', 'composed', button);
});

test('a -kor form is worked out from the word, with no owner in the note', async ({ page }) => {
  // No lesson text has one to tap, so the look-up is asked for it.
  await page.route('**/api/word?*', (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set('form', 'tízkor');
    return route.continue({ url: url.href });
  });
  await page.goto('/learn/a1-pronouns-questions');
  const button = word(page, 'tanár');
  await button.click();
  await expect(popover(page)).toContainText('Worked out from the word and the ending -kor.');
  await shots(page, '270', 'kor', button);
});

test('a word the dictionary lacks is called unknown', async ({ page }) => {
  // The full dictionary has every word of a lesson, so the look-up asks for a word that no dictionary has.
  await page.route('**/api/word?*', (route) => {
    const url = new URL(route.request().url());
    url.searchParams.set('form', 'xqzzyx');
    return route.continue({ url: url.href });
  });
  await page.goto('/learn/a1-pronouns-questions');
  const button = word(page, 'tanár');
  await button.click();
  await expect(popover(page)).toContainText('Ismeretlen szó');
  await expect(popover(page)).toContainText('We have no entry for this yet.');
  await shots(page, 'W06', 'unknown', button);
});

test('a failed look-up says so and can be tried again', async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  await page.route('**/api/word*', (route) => route.fulfill({ status: 500 }));
  await word(page, 'házban').click();
  await expect(popover(page)).toContainText('Couldn’t look that up.');
  await page.unroute('**/api/word*');
  await popover(page).getByRole('button', { name: 'Try again' }).click();
  await expect(popover(page)).toContainText('house');
});

test('a sentence with tappable words is still plain text', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/learn/a1-pronouns-questions');
  const sentence = page.locator('p[lang="hu"]').filter({ hasText: 'Ki ez' });
  await expect(sentence).toHaveText('Ki ez? — Ő Anna. Ő tanár.', { useInnerText: true });
  await expect(sentence.getByRole('button')).toHaveCount(0);
  await expect(sentence.locator('[tabindex], [role], [aria-label]')).toHaveCount(0);
  await expectNoA11yViolations(page);
});

for (const [name, dismiss] of [
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
  ['a click elsewhere', (page: Page) => page.getByRole('heading', { level: 1 }).click()]
] as const) {
  test(`${name} while the popover’s code is still coming opens nothing`, async ({ page }) => {
    await page.goto('/learn/a1-vowel-harmony');
    await page.waitForLoadState('networkidle');
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let asked = 0;
    await page.route('**/*.js', async (route) => {
      asked++;
      await held;
      await route.continue();
    });
    await word(page, 'házban').click();
    await expect.poll(() => asked).toBeGreaterThan(0);
    await dismiss(page);
    release();
    await page.waitForLoadState('networkidle');
    // The code is here now: a second tap shows it, so the first one had its chance.
    await expect(popover(page)).toHaveCount(0);
    await word(page, 'kertben').click();
    await expect(popover(page)).toHaveCount(1);
    await expect(popover(page)).toContainText('garden');
  });
}

test('a word tapped before the scripts have run does not break the page', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/learn/a1-vowel-harmony', { waitUntil: 'commit' });
  await word(page, 'házban').click();
  release();
  await waitForHydration(page);
  await word(page, 'házban').click();
  await expect(popover(page)).toContainText('house');
});

test('no word of an exercise can be tapped before it is answered', async ({ page }) => {
  await page.goto('/learn/a1-greetings');
  await expect(page.locator('[data-at]').first()).toBeVisible();
  await expect(page.locator('[data-exercise-id] [data-at]')).toHaveCount(0);

  const card = page.locator('[data-exercise-type="card_flip"]');
  await card.getByRole('button', { name: 'flip card:' }).click();
  await expect(card.locator('[data-at]')).toHaveCount(0);
  await card.getByRole('button', { name: 'Knew it' }).click();
  await expect(card.locator('[data-at]').first()).toBeVisible();

});

// Written out, not computed: the page builds them from the fragments around each gap.
const DIALOGUES: [lesson: string, answers: string[], lines: string[]][] = [
  ['a1-greetings', ['napot', 'Köszönöm'], ['A: Jó napot kívánok! Egy teát kérek.', 'B: Tessék. A: Köszönöm szépen!']],
  ['a1-accusative', ['t', 't'], ['A: Kérek két almát és egy körtét.', 'B: Tessék! Köszönöm a vásárlást!']],
  ['a1-verb-to-be', ['vagyok', 'vagy'], ['A: Szia! Anna vagyok. És te?', 'B: Péter vagyok. Hol vagy?']]
];

for (const [lesson, answers, lines] of DIALOGUES) {
  test(`the dialogue of ${lesson} can be tapped only when every gap is right, as whole sentences`, async ({ page }) => {
    await page.goto(`/learn/${lesson}`);
    const dialogue = page.locator('[data-exercise-type="dialogue"]');
    const answer = async (i: number, value: string) => {
      await dialogue.getByRole('textbox').nth(i).fill(value);
      await dialogue.getByRole('button', { name: 'Check' }).nth(i).click();
      await expect(dialogue.getByTestId(`feedback-${i}`)).toBeVisible();
    };
    // The last gap first, then a wrong try: neither shows a line, which could hold the other answer.
    await answer(1, answers[1]);
    await answer(0, 'zzz');
    await expect(dialogue.getByTestId('line')).toHaveCount(0);
    await expect(dialogue.locator('[data-at]')).toHaveCount(0);
    await answer(0, answers[0]);
    await expect(dialogue.getByTestId('line')).toHaveText(lines, { useInnerText: true });
    await expect(dialogue.locator('[data-at]').first()).toBeVisible();

    // A gap that is changed is no longer right: check one, erase it, check another.
    await page.reload();
    await waitForHydration(page);
    await answer(0, answers[0]);
    await dialogue.getByRole('textbox').nth(0).fill('');
    await expect(dialogue.getByTestId('feedback-0')).toHaveCount(0);
    await answer(1, answers[1]);
    await expect(dialogue.getByTestId('line')).toHaveCount(0);
    await expect(dialogue.locator('[data-at]')).toHaveCount(0);
  });
}

test('a drill’s sentence can be tapped only after the answer', async ({ page }) => {
  await page.goto('/practice/drill-inessive');
  await expect(page.getByTestId('round-progress')).toBeVisible();
  await expect(page.locator('main [data-at]')).toHaveCount(0);
  await page.getByLabel('answer').fill(await rightAnswer(page));
  await page.keyboard.press('Enter');
  await page.getByTestId('solution').locator('[data-at]').first().click();
  await expect(popover(page)).toBeVisible();
});

test('a grammar page has tappable examples and one keyboard switch', async ({ page }) => {
  await page.goto('/grammar/inessive');
  await expect(keyboardSwitch(page)).toHaveCount(1);
  await page.locator('main [data-at]').first().click();
  await expect(popover(page)).toBeVisible();
  await expect(popover(page)).not.toContainText('Looking up');
});

/** Longer than a tap waits, so that whatever was going to open has. */
const settle = (page: Page) => page.waitForTimeout(800);

for (const [gesture, make] of [
  ['a double click', (page: Page) => word(page, 'házban').dblclick()],
  [
    'a slow drag over a word',
    async (page: Page) => {
      const box = (await word(page, 'házban').boundingBox())!;
      await page.mouse.move(box.x + 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 5 });
      await page.mouse.up();
    }
  ]
] as const) {
  test(`${gesture} selects and opens nothing`, async ({ page }) => {
    await page.goto('/learn/a1-vowel-harmony');
    await waitForHydration(page);
    const sent = lookups(page);
    await make(page);
    await settle(page);
    expect(await page.evaluate(() => window.getSelection()!.toString())).not.toBe('');
    await expect(popover(page)).toHaveCount(0);
    expect(sent).toEqual([]);
  });
}

/** Loads the lesson and then holds the page's timers still, until they are run by hand. */
async function withStoppedClock(page: Page) {
  await page.clock.install();
  await page.goto('/learn/a1-vowel-harmony');
  await waitForHydration(page);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 10_000);
}

test('a mouse click waits for a possible double click', async ({ page }) => {
  await withStoppedClock(page);
  const button = word(page, 'házban');
  // Once through first, so that the popover's code is here and only the wait can hold it back.
  await button.click();
  await page.clock.runFor(300);
  await expect(popover(page)).toContainText('house');
  await page.keyboard.press('Escape');
  await button.click();
  await page.clock.runFor(299);
  await expect(popover(page)).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(popover(page)).toBeVisible();
});

test('a double click whose second press is held opens nothing and asks nothing', async ({ page }) => {
  await withStoppedClock(page);
  // Once through on another word, so that the popover’s code is here and only the wait holds it back.
  await word(page, 'kertben').click();
  await page.clock.runFor(300);
  await expect(popover(page)).toContainText('garden');
  await page.keyboard.press('Escape');
  const sent = lookups(page);
  await word(page, 'házban').hover();
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
  await page.clock.runFor(150);
  await page.mouse.down({ clickCount: 2 });
  await page.clock.runFor(400);
  await expect(popover(page)).toHaveCount(0);
  await page.mouse.up({ clickCount: 2 });
  await page.clock.runFor(400);
  await expect(popover(page)).toHaveCount(0);
  expect(sent).toEqual([]);
});

test('a double click inside the popover leaves it open', async ({ page }) => {
  await page.goto('/learn/a1-vowel-harmony');
  await waitForHydration(page);
  await word(page, 'házban').click();
  await popover(page).getByText('house').first().dblclick();
  await expect(popover(page)).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a long touch opens nothing; a tap does', async ({ page }) => {
    await page.goto('/learn/a1-vowel-harmony');
    await waitForHydration(page);
    const sent = lookups(page);
    const button = word(page, 'házban');
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await page.waitForTimeout(1_000);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle(page);
    await expect(popover(page)).toHaveCount(0);
    expect(sent).toEqual([]);
    await page.evaluate(() => window.getSelection()!.removeAllRanges());
    await button.tap();
    await expect(popover(page)).toContainText('house');
  });

  test('a tap opens at once, with no wait for a double click', async ({ page }) => {
    await withStoppedClock(page);
    await word(page, 'házban').tap();
    await expect(popover(page)).toContainText('house');
  });

  test('a popover whose word is scrolled away closes and gives the word the focus', async ({ page }) => {
    await page.goto('/learn/a1-vowel-harmony');
    await waitForHydration(page);
    const button = word(page, 'házban');
    await button.click();
    await expect(popover(page)).toContainText('house');
    await page.evaluate(() => window.scrollBy(0, 40));
    await expect(popover(page)).toBeInViewport();
    await page.evaluate(() => window.scrollBy(0, 1_000));
    await expect(button).not.toBeInViewport();
    await expect(popover(page)).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(button).not.toBeInViewport(); // the focus did not scroll the page back
  });
});

test('the switch cannot be used before the scripts have run', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/*.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/learn/a1-vowel-harmony', { waitUntil: 'commit' });
  await expect(keyboardSwitch(page)).toBeDisabled();
  release();
  await keyboardSwitch(page).check();
  await expect(page.getByRole('button', { name: 'kertben', exact: true })).toBeVisible();
});

test('checkpoints and the placement test start with nothing to tap', async ({ page }) => {
  await page.goto('/assess/a1-assessment');
  await expect(page.locator('[data-exercise-type]').first()).toBeVisible();
  await expect(page.locator('main [data-at]')).toHaveCount(0);
  await page.goto('/placement');
  await expect(page.locator('main [data-at]')).toHaveCount(0);
});

test('a lesson with tappable words stays within the budget', async ({ page }) => {
  // A lesson with examples and word tables; the alphabet lesson of the release check has none.
  await page.goto('/learn/a1-greetings');
  await expect(page.locator('[data-at]').first()).toBeVisible();
  await expectWithinBudget(page);
});

test.describe('with an empty dictionary, as the live site has', () => {
  const name = `${process.env.LH_DB}_empty`;
  const admin = async (sql: string) => {
    const db = new pg.Client(process.env.DATABASE_URL);
    await db.connect();
    await db.query(sql);
    await db.end();
  };
  let site: Awaited<ReturnType<typeof startApp>>;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin(`CREATE DATABASE ${name}`);
    const DATABASE_URL = process.env.DATABASE_URL!.replace(/[^/]+$/, name);
    for (const script of ['scripts/migrate.js', 'scripts/import-content.js']) {
      execFileSync(process.execPath, [script], { env: { ...process.env, DATABASE_URL, IMPORT_DRAFTS: '1' } });
    }
    site = await startApp({ DATABASE_URL });
  });
  test.afterAll(async () => {
    test.setTimeout(120_000);
    // Wait for it to stop: dropping a database under a running app crashes it, noisily.
    if (site) await new Promise((stopped) => (site.app.once('exit', stopped), site.app.kill()));
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  });

  test('pasting a text is not offered: every word would be unknown', async ({ page }) => {
    await page.goto(`${site.url}/read/paste`);
    await expect(page.getByText('not switched on just now')).toBeVisible();
  });

  test('lessons show plain text, with nothing to tap', async ({ page }) => {
    await page.goto(`${site.url}/learn/a1-vowel-harmony`);
    await expect(page.getByText('a házban — a kertben')).toBeVisible();
    await expect(page.locator('[data-at]')).toHaveCount(0);
    await expect(keyboardSwitch(page)).toHaveCount(0);
    await page.goto(`${site.url}/help`);
    await expect(page.getByRole('heading', { name: 'Tap a word' })).toHaveCount(0);
  });

  test('a story still says what each word means, and asks for no look-up', { tag: '@a11y' }, async ({ page }) => {
    const sent = lookups(page);
    await page.goto(`${site.url}/read/story-reader-test-2`);
    await word(page, 'boltból').click();
    await expect(popover(page).getByTestId('story-gloss')).toHaveText('Here: out of the shop');
    await expect(popover(page)).not.toContainText('Looking up');
    await expectNoA11yViolations(page);
    await page.keyboard.press('Escape');
    await keyboardSwitch(page).check();
    await page.getByRole('button', { name: 'kulcs', exact: true }).first().press('Enter');
    await expect(popover(page).getByTestId('story-gloss')).toHaveText('Here: key');
    expect(sent).toEqual([]);
  });

  // Plain text is what a lesson page was before words could be tapped, so it is the measure.
  test('with the switch off, a lesson tabs and reads as plain text, but for the switch', { tag: '@a11y' }, async ({ page, context }) => {
    // Earlier dialogue answers would add a resume link only in the populated database.
    await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-word-${crypto.randomUUID()}@example.com` });
    for (const lesson of ['a1-greetings', 'a1-pronouns-questions']) {
      await page.goto(`${site.url}/learn/${lesson}`);
      await saveReady(page);
      const stops = await tabStops(page);
      const read = await page.locator('main').ariaSnapshot();
      await page.goto(`/learn/${lesson}`);
      await expect(page.locator('[data-at]').first()).toBeVisible();
      await saveReady(page);
      expect(await page.locator('main').ariaSnapshot()).toContain('Look up words with the keyboard');
      expect((await page.locator('main').ariaSnapshot()).replace(/^.*(switch|Look up words with the keyboard).*\n/gm, '')).toBe(read);
      const withWords = await tabStops(page);
      expect(withWords.length).toBe(stops.length + 1);
    }
  });
});
