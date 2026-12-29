import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { APIRequestContext, Page } from '@playwright/test';
import { parse } from 'yaml';
import { classifySequence } from '../src/lib/engine/validate';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { rightAnswer } from './helpers/drill';
import { expectWithinBudget } from './helpers/perf';
import { shots } from './helpers/screens';

const DRILL = '/practice/drill-inessive';
const progress = (page: Page) => page.getByTestId('round-progress');

const exported = async (request: APIRequestContext) => (await request.get('/account/export')).json();

/** Answers the item on the page with Enter only, and returns the whole sentence. */
async function answer(page: Page, text: string, feedback: string) {
  await page.getByLabel('answer').fill(text);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('feedback')).toContainText(feedback);
  const sentence = await page.getByTestId('solution').locator('[lang="hu"]').innerText();
  await expect(page.getByRole('button', { name: /Next|See your score/ })).toBeFocused();
  await page.keyboard.press('Enter');
  return sentence;
}

test('either form of a word that has two is right, and the other one is named', async ({ page }) => {
  await page.goto('/practice/drill-smoke-test');
  await page.getByLabel('answer').fill('várjál');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('feedback')).toContainText('Correct!');
  await expect(page.getByTestId('solution')).toContainText('Várj egy kicsit!');
  await expect(page.getByTestId('solution')).toContainText('Also right: várjál');
});

test.describe('signed in', () => {
  test.use({ extraHTTPHeaders: { 'X-Forwarded-User': `e2e-practice-${Date.now()}-${Math.random()}@example.com` } });

  test('a full round: score, what was missed, and another round that asks it again', async ({ page }) => {
    await page.goto('/practice');
    await expect(page.getByText('not tried yet').first()).toBeVisible();
    await page.getByRole('link', { name: /In the shop, in the garden/ }).click();

    await expect(progress(page)).toHaveText('1 of 10');
    const wrong = await answer(page, 'nem', 'Not quite');
    await expect(progress(page)).toHaveText('2 of 10');
    const plain = (await rightAnswer(page)).normalize('NFD').replace(/\p{M}/gu, '');
    const accents = plain === (await rightAnswer(page)) ? 'Correct!' : 'check the accents';
    await answer(page, plain, accents);
    for (let n = 3; n <= 10; n++) {
      await expect(progress(page)).toHaveText(`${n} of 10`);
      await answer(page, await rightAnswer(page), 'Correct!');
    }
    const result = page.getByTestId('round-result');
    await expect(result.getByRole('heading', { level: 2 })).toHaveText(`${accents === 'Correct!' ? 9 : 8} of 10 right first time`);
    await expect(result.getByRole('listitem').first()).toContainText(wrong);

    await result.getByRole('button', { name: 'Another round' }).click();
    await expect(progress(page)).toHaveText('1 of 10');
    const seen: string[] = [];
    for (let n = 1; n <= 10; n++) {
      await expect(progress(page)).toHaveText(`${n} of 10`);
      seen.push(await answer(page, await rightAnswer(page), 'Correct!'));
    }
    expect(seen).toContain(wrong);
    expect(new Set(seen).size).toBe(10);

    // Answers are sent in the background, so the last ones may still be on their way.
    await expect.poll(async () => (await exported(page.request)).attemptLog.length).toBe(20);
    const { attemptLog } = await exported(page.request);
    expect(attemptLog[0]).toMatchObject({ source: 'drill', ref: expect.stringMatching(/^drill:drill-inessive:/) });
    await page.goto('/practice');
    await expect(page.getByTestId('suggested').getByRole('link')).toHaveCount(1);
    // Two drills may train one skill, and each then shows the score.
    await expect(page.getByText(/your score is \d+%/).first()).toBeVisible();
    await page.goto('/');
    await expect(page.getByTestId('card-practice')).toContainText('Practise: In the shop, in the garden');
  });

  test('the first answer counts, and a second try is not stored', async ({ page }) => {
    await page.goto(DRILL);
    const sent: string[] = [];
    page.on('request', (r) => void (r.method() === 'POST' && r.url().endsWith('/api/attempts') && sent.push(r.postData()!)));
    const right = await rightAnswer(page);
    await page.getByLabel('answer').fill('nem');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Next' })).toBeFocused();
    await page.getByLabel('answer').fill(right);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('feedback')).toContainText('Correct!');
    expect(sent.map((body) => JSON.parse(body).result)).toEqual(['wrong']);
  });

  test('an answer to something that is not a drill item is refused', async ({ page }) => {
    const accountId = (await exported(page.request)).user.id;
    for (const ref of ['drill:drill-inessive:i-am:iskola', 'drill:nope:i-am:bolt', 'x']) {
      const data = { ref, result: 'correct', eventId: randomUUID(), accountId };
      expect((await page.request.post('/api/attempts', { data })).status(), ref).toBe(404);
    }
    expect((await page.request.post('/api/attempts', { data: { result: 'correct' } })).status()).toBe(400);
  });

  test('an answer sent again counts once, and one without its event or account, or from another account, not at all', async ({ page, context }) => {
    await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-practice-replay-${randomUUID()}@example.com` });
    const post = async (data: object) => (await page.request.post('/api/attempts', { data: { ref: 'drill:drill-inessive:i-am:bolt', result: 'wrong', ...data } })).status();
    const event = { eventId: randomUUID(), accountId: (await exported(page.request)).user.id };
    expect(await post({})).toBe(400);
    expect(await post({ eventId: event.eventId })).toBe(400);
    expect(await post({ accountId: event.accountId })).toBe(400);
    expect(await post({ ...event, accountId: randomUUID() })).toBe(409);
    expect((await exported(page.request)).attemptLog).toEqual([]);

    expect(await post(event)).toBe(200);
    const once = await exported(page.request);
    expect(once.attemptLog).toEqual([expect.objectContaining({ source: 'drill', eventId: event.eventId, result: 'wrong' })]);
    expect(await post({ ...event, result: 'correct' })).toBe(200);
    const twice = await exported(page.request);
    for (const part of ['attemptLog', 'skills', 'srs', 'reviewLog']) expect(twice[part], part).toEqual(once[part]);
  });
});

test('a visitor can do a drill, and nothing is sent or kept', async ({ page }) => {
  await page.goto('/practice');
  await expect(page.getByText('your answers are not kept')).toBeVisible();
  await expectWithinBudget(page);
  await page.goto(DRILL);
  const posts: string[] = [];
  page.on('request', (r) => void (r.method() === 'POST' && posts.push(r.url())));
  await answer(page, await rightAnswer(page), 'Correct!');
  await expect(progress(page)).toHaveText('2 of 10');
  expect(posts).toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('guest')))).toEqual([]);
  await expectWithinBudget(page);
});

test('the hub and the drill are in the sitemap, and an unknown drill is not found', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  expect(xml).toContain('/practice</loc>');
  expect(xml).toContain(`${DRILL}</loc>`);
  expect((await request.get('/practice/nope')).status()).toBe(404);
});

test('the Practice pages are accessible on a phone and a desktop', { tag: '@a11y' }, async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/practice');
    await expectNoA11yViolations(page);
    await page.goto(DRILL);
    await expectNoA11yViolations(page);
    await page.getByLabel('answer').fill('nem');
    await page.getByRole('button', { name: 'Check' }).click();
    await expect(page.getByTestId('solution')).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole('button', { name: 'Next' }).click();
    for (let n = 2; n <= 10; n++) await answer(page, 'nem', 'Not quite');
    await expect(page.getByTestId('round-result')).toBeVisible();
    await expectNoA11yViolations(page);
  }
});

const ORDER = parse(readFileSync('content/drills/prefix-position.yaml', 'utf8'));

// Reversing can give the right answer when the first and last tiles match.
const wrongOrder = (words: string[]) => [...words.slice(1), words[0]];

test('the wrong order is rejected for every word-order frame', () => {
  for (const { id, words, answer } of ORDER.frames) {
    expect(classifySequence(wrongOrder(words), answer), id).toBe('wrong');
  }
});

/** Presses the tiles of the word-order item on the page, in the right order or the first one last, and gives its frame. */
async function arrange(page: Page, right = true) {
  const shown = await page.locator('[data-exercise-type="sentence_build"] p').first().innerText();
  const frame = ORDER.frames.find((f: { en: string }) => f.en === shown);
  for (const word of right ? frame.words : wrongOrder(frame.words)) {
    await page.getByRole('group', { name: 'word tiles' }).getByRole('button', { name: word, exact: true }).first().click();
  }
  await page.getByRole('button', { name: 'Check' }).click();
  return frame;
}

test('a word-order round: the tiles in the right order count, and each answer gives its reason', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-practice-order-${randomUUID()}@example.com` });
  await page.goto(`/practice/${ORDER.id}`);
  const missed = await arrange(page, false);
  await expect(page.getByTestId('feedback')).toContainText('Not quite');
  await expect(page.getByTestId('solution').locator('[lang="hu"]')).toHaveText(missed.answer);
  await expect(page.getByTestId('solution')).toContainText(missed.why);
  await page.getByRole('button', { name: 'Next' }).click();
  const got = await arrange(page);
  await expect(page.getByTestId('feedback')).toContainText('Correct!');
  await expect(page.getByTestId('solution').locator('[lang="hu"]')).toHaveText(got.answer);
  const log = async () => (await exported(page.request)).attemptLog.map((a: { ref: string; result: string }) => [a.ref, a.result]);
  await expect.poll(async () => (await log()).sort()).toEqual([[missed, 'wrong'], [got, 'correct']].map(([f, result]) => [`drill:${ORDER.id}:${f.id}:order`, result]).sort());
});

test('a word-order round is accessible, and pictured', { tag: '@a11y' }, async ({ page }) => {
  await page.goto(`/practice/${ORDER.id}`);
  await expectNoA11yViolations(page);
  await shots(page, 'P07', 'order-question');
  await arrange(page);
  await expect(page.getByTestId('solution')).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'P07', 'order-answered');
});

for (const right of [true, false]) {
  test(`an ending picked ${right ? 'rightly' : 'wrongly'} is marked so, and joins its word without the hyphen`, async ({ page }) => {
    const { frames } = parse(readFileSync('content/drills/vowel-harmony.yaml', 'utf8'));
    await page.goto('/practice/drill-vowel-harmony');
    const item = page.locator('[data-exercise-type="mcq"]');
    const shown = await item.locator('p').first().innerText();
    const { options, answer } = frames.find((f: { hu: string }) => f.hu === shown);
    const picked: string = right ? answer : options.find((o: string) => o !== answer);
    await item.getByRole('button', { name: picked, exact: true }).click();
    await expect(page.getByTestId('feedback')).toContainText(right ? 'Correct!' : 'Not quite');
    await expect(page.getByTestId('solution').locator('[lang="hu"]')).toHaveText(shown.replace('___', answer.slice(1)));
  });
}
