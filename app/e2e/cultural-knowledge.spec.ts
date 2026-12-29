import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { parse } from 'yaml';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { expectWithinBudget } from './helpers/perf';
import { PLAN_EXAMS, type PlanExam } from '../src/lib/exams/plan';
import { shots } from './helpers/screens';

const TOPIC = '/exams/cultural-knowledge/symbols';
const QUESTIONS = parse(readFileSync('content/cultural/symbols.yaml', 'utf8')).questions;

test('a visitor reads a topic: its readers, its words and the notice', { tag: '@a11y' }, async ({ page }) => {
  await page.goto(TOPIC);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Nemzeti jelképek és ünnepek');
  await expect(page.locator('main a[href^="/read/"]')).toHaveCount(3);
  const words = page.getByTestId('topic-words');
  expect(await words.getByRole('listitem').count()).toBeGreaterThanOrEqual(30);
  await expect(words.getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByTestId('exam-notice')).toContainText('study aid, not legal advice');
  await expectNoA11yViolations(page);
  await expectWithinBudget(page);
});

test('the exam page: what it is, the notice, and the six topics with three readers each', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/exams');
  await page.getByRole('link', { name: 'Study for the cultural knowledge exam' }).click();
  await expect(page.getByTestId('checked')).toHaveText(
    /^Last checked \d+ \w+ 20\d\d\. This page is a study aid, not legal advice\. Check the official page before you apply\.$/
  );
  await expect(page.locator('main')).toContainText('You need 16 of 30 points.');
  await expect(page.locator('main a[rel="external"]').first()).toBeVisible();
  const topics = page.locator('[data-topic]');
  await expect(topics).toHaveCount(6);
  for (let n = 1; n <= 5; n++) await expect(page.getByTestId('mocks').locator(`a[href="/exams/cultural-mock-${n}"]`)).toBeVisible();
  for (const topic of await topics.all()) await expect(topic.locator('a[href^="/read/"]')).toHaveCount(3);
  await expectNoA11yViolations(page);
  await expectWithinBudget(page);
  await shots(page, 'E03', 'track');
  await topics.first().getByRole('link', { name: /words/ }).click();
  await expect(page).toHaveURL(TOPIC);
});

test('the citizenship exam has a track of its own: nine topics, a word list and a quiz', { tag: '@a11y' }, async ({ page, context, request, baseURL }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-citizenship-${crypto.randomUUID()}@example.com` });
  await page.goto('/exams');
  await page.getByRole('link', { name: 'Study for the citizenship exam' }).click();
  await expect(page).toHaveURL('/exams/citizenship');
  await expect(page.getByTestId('checked')).toContainText('study aid, not legal advice');
  await expect(page.locator('main a[rel="external"]').first()).toBeVisible();
  const topics = page.locator('[data-topic]');
  await expect(topics).toHaveCount(9);
  for (const topic of await topics.all()) await expect(topic.locator('a[href^="/read/"]').first()).toBeVisible();
  for (let n = 1; n <= 5; n++) await expect(page.getByTestId('mocks').locator(`a[href="/exams/citizenship-mock-${n}"]`)).toBeVisible();
  const oral = page.getByTestId('oral').getByRole('link');
  await expect(oral).toHaveCount(10);
  await expect(oral.first()).toHaveAttribute('href', '/speak/citizenship-oral-01');
  await expectNoA11yViolations(page);
  await expectWithinBudget(page);
  await shots(page, 'Z08', 'track');
  await shots(page, 'Z08', 'oral-and-mocks', page.locator('#oral'));

  await oral.first().click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Citizenship oral 1');
  await shots(page, 'Z08', 'oral');
  await page.goBack();

  await topics.first().getByRole('link', { name: /words/ }).click();
  await expect(page).toHaveURL('/exams/citizenship/europe');
  await expect(page.locator('main a[href^="/read/"]').first()).toBeVisible();
  await page.getByTestId('topic-words').getByRole('button', { name: 'Add all to my review' }).click();
  await expect(page.getByTestId('topic-words').getByRole('button', { name: 'All in your review' })).toBeVisible();
  await shots(page, 'Z08', 'topic');

  await page.locator('main a[href="/read/story-ket-tanacs"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Két tanács');
  await shots(page, 'Z08', 'reader');
  await page.goBack();

  await page.getByRole('link', { name: 'Practice quiz: 20 questions' }).click();
  const [first] = parse(readFileSync('content/citizenship/europe.yaml', 'utf8')).questions;
  expect(await answerRight(page, first)).toBe(200);
  await expect(page.getByTestId('quiz-progress')).toContainText('1 of 20');
  await expectNoA11yViolations(page);
  await shots(page, 'Z08', 'quiz', page.locator(`[data-question="${first.id}"]`));
  // The topics of one exam are not pages of the other.
  for (const path of ['citizenship/symbols', 'cultural-knowledge/europe']) expect((await request.get(`/exams/${path}`)).status(), path).toBe(404);
  // Nor for a visitor: neither asks to sign in first, and the track's name is not taken for a paper's.
  expect((await request.get('/exams/citizenship/results/x', { maxRedirects: 0 })).status()).toBe(404);
  expect((await request.post('/exams/citizenship/symbols/review', { headers: { Origin: baseURL! }, data: {} })).status()).toBe(404);
});

test('Today leads a learner who plans for this exam to the next topic, and nobody else, while exams are on', async ({ page, context, request }) => {
  const headers = { 'X-Forwarded-User': `e2e-cultural-plan-${crypto.randomUUID()}@example.com` };
  await context.setExtraHTTPHeaders(headers);
  const card = page.getByRole('link', { name: /Topic: / });
  const plan = async (exam: PlanExam) => {
    await page.goto('/exams/plan');
    await page.getByLabel('Exam', { exact: true }).selectOption(exam);
    await page.getByLabel('Any date').fill(new Date(Date.now() + 200 * 864e5).toISOString().slice(0, 10));
    await page.getByRole('button', { name: 'Save the plan' }).click();
    // The previous plan stays visible until the save finishes.
    await expect(page.getByTestId('plan').getByRole('heading', { level: 2 })).toContainText(PLAN_EXAMS[exam].name);
    await page.goto('/');
  };
  await plan('ecl');
  await expect(page.getByTestId('pace')).toBeVisible();
  await expect(card).toHaveCount(0);
  await plan('cultural');
  await expect(page.getByText('Your cultural knowledge exam')).toBeVisible();
  await shots(page, 'E03', 'today', card);
  await card.click();
  await expect(page).toHaveURL(TOPIC);
  await plan('citizenship');
  await expect(page.getByText('Your citizenship exam')).toBeVisible();
  await expect(card).toHaveAttribute('href', '/exams/citizenship/europe');
  await shots(page, 'Z08', 'today', card);
  await plan('cultural');

  // With every reader read, it leads to the mocks.
  await page.goto('/exams/cultural-knowledge');
  const readers = await page.locator('[data-topic] a[href^="/read/"]').evaluateAll((links) => links.map((a) => a.getAttribute('href')!));
  expect(readers).toHaveLength(18);
  const finish = { position: 0, met: {}, readingId: crypto.randomUUID() };
  const replies = await page.evaluate(
    ([paths, body]) => Promise.all(paths.map((p) => fetch(`${p}/progress`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then((r) => r.status))),
    [readers, JSON.stringify(finish)] as const
  );
  expect(new Set(replies)).toEqual(new Set([200]));
  await page.goto('/');
  await page.getByRole('link', { name: /Sit a mock exam/ }).click();
  await expect(page).toHaveURL('/exams/cultural-knowledge#mocks');
  await expect(page.locator('#mocks')).toBeInViewport();
  await expect(page.locator('#mocks')).toHaveText('Mock exams');

  const { url, app } = await startApp({ PUBLIC_FEATURES: 'read' });
  try {
    for (const path of ['/exams/cultural-knowledge', TOPIC, `${TOPIC}/quiz`]) expect((await request.get(url + path)).status(), path).toBe(404);
    expect((await request.post(`${url}${TOPIC}/review`, { headers: { ...headers, Origin: url }, data: {} })).status()).toBe(404);
    expect(await (await request.get(`${url}/sitemap.xml`)).text()).not.toContain('cultural-knowledge');
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('a[href*="/exams"]')).toHaveCount(0);
  } finally {
    app.kill();
  }
});

test('a word is looked up with the keyboard alone', { tag: '@a11y' }, async ({ page }) => {
  await page.goto('/exams/cultural-knowledge/literature-music');
  await waitForHydration(page);
  const word = page.getByRole('button', { name: 'költő', exact: true });
  await expect(word).toHaveCount(0);
  await page.getByRole('switch', { name: 'Look up words with the keyboard' }).focus();
  await page.keyboard.press('Space');
  // The words come next, in the order of the list. This is the second.
  for (let i = 0; i < 2; i++) await page.keyboard.press('Tab');
  await expect(word).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('word-popover')).toContainText('poet');
  await expectNoA11yViolations(page);
  await page.keyboard.press('Escape');
  await expect(word).toBeFocused();
});

test('an unknown topic is not found, and the sitemap lists the topics of both exams and their quizzes', async ({ request }) => {
  expect((await request.get('/exams/cultural-knowledge/sport')).status()).toBe(404);
  const xml = await (await request.get('/sitemap.xml')).text();
  expect(xml.match(/\/exams\/cultural-knowledge\/[a-z-]+(\/quiz)?<\/loc>/g)).toHaveLength(12);
  expect(xml.match(/\/exams\/citizenship\/[a-z-]+(\/quiz)?<\/loc>/g)).toHaveLength(18);
});

test('a learner adds one word, then all of them, to the review', { tag: '@a11y' }, async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-cultural-${crypto.randomUUID()}@example.com` });
  await page.goto(TOPIC);
  await shots(page, 'E03', 'topic');
  const words = page.getByTestId('topic-words');
  await words.getByRole('button', { name: /^Add to my review/ }).first().click();
  await expect(words.getByRole('button', { name: /In your review ./ })).toHaveCount(1);
  await words.getByRole('button', { name: 'Add all to my review' }).click();
  await expect(words.getByRole('button', { name: 'All in your review' })).toBeVisible();
  await expectNoA11yViolations(page);
  await shots(page, 'E03', 'words-added', words);

  await page.goto('/review');
  await expect(page.getByRole('button', { name: /show|flip/i })).toBeVisible();
});

test('a visitor takes a quiz: the English at a tap, and each answer explained at once', { tag: '@a11y' }, async ({ page }) => {
  await page.goto(TOPIC);
  await page.getByRole('link', { name: 'Practice quiz: 20 questions' }).click();
  const [first] = QUESTIONS;
  const box = page.locator(`[data-question="${first.id}"]`);
  await expect(page.locator('[data-question]')).toHaveCount(20);
  await expect(page.getByTestId('quiz-progress')).toContainText('Sign in');

  await expect(box.getByText(first.payload.translation)).toBeHidden();
  await box.getByText('In English').click();
  await expect(box.getByText(first.payload.translation)).toBeVisible();

  const right = first.payload.options[first.payload.correctIndex];
  await box.getByRole('radio', { name: first.payload.options.find((o: string) => o !== right), exact: true }).check();
  await expect(box.getByTestId('feedback')).toHaveCount(0);
  await box.getByRole('button', { name: 'Check' }).click();
  await expect(box.getByTestId('feedback')).toContainText('Not right');
  await expect(box.getByTestId('feedback')).toContainText(right);
  await expect(box.getByTestId('feedback')).toContainText(first.explanation.replaceAll('`', ''));
  const status = box.getByRole('status');
  await expect(status).toContainText('Checked in:');
  const sources = status.getByRole('link');
  await expect(sources).toHaveCount(first.sources.length);
  for (const link of await sources.all()) await expect(link).toHaveAttribute('aria-live', 'off');
  await expect(page.getByTestId('exam-notice')).toContainText('study aid, not legal advice');
  await expectNoA11yViolations(page);
  await expectWithinBudget(page);
});

test('a learner’s right answers are counted, also after a reload', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-cultural-quiz-${crypto.randomUUID()}@example.com` });
  await page.goto(`${TOPIC}/quiz`);
  const [first] = QUESTIONS;
  const box = page.locator(`[data-question="${first.id}"]`);
  await box.getByRole('radio', { name: first.payload.options[first.payload.correctIndex], exact: true }).check();
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/attempts'));
  await box.getByRole('button', { name: 'Check' }).click();
  await expect(box.getByTestId('feedback')).toContainText('✓ Right');
  expect((await saved).ok()).toBe(true);
  await expect(page.getByTestId('quiz-progress')).toContainText('1 of 20');
  await box.getByText('In English').click();
  await shots(page, 'E03', 'quiz', box);
  await page.reload();
  await expect(page.getByTestId('quiz-progress')).toContainText('1 of 20');
});

const MCQS = QUESTIONS.filter((q: { type: string }) => q.type === 'mcq');
async function answerRight(page: Page, { id, payload }: { id: string; payload: { options: string[]; correctIndex: number } }) {
  const box = page.locator(`[data-question="${id}"]`);
  await box.getByRole('radio', { name: payload.options[payload.correctIndex], exact: true }).check();
  const reply = page.waitForResponse((r) => r.url().endsWith('/api/attempts'));
  await box.getByRole('button', { name: 'Check' }).click();
  return (await reply).status();
}

test('a quiz starts again when another account signs in between two answers', async ({ page, context }) => {
  const signIn = (who: string) => context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-quiz-${who}-${crypto.randomUUID()}@example.com` });
  await signIn('first');
  await page.goto(`${TOPIC}/quiz`);
  expect(await answerRight(page, MCQS[0])).toBe(200);
  await expect(page.getByTestId('quiz-progress')).toContainText('1 of 20');

  await signIn('second'); // as in another tab
  expect(await answerRight(page, MCQS[1])).toBe(409);
  await expect(page.getByTestId('quiz-progress')).toContainText('0 of 20');
  await expect(page.getByTestId('feedback')).toHaveCount(0);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  expect(await answerRight(page, MCQS[1])).toBe(200);
  await expect(page.getByTestId('quiz-progress')).toContainText('1 of 20');
});

test('the count of right answers is each topic’s own', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-quiz-topics-${crypto.randomUUID()}@example.com` });
  const quiz = page.getByRole('link', { name: 'Practice quiz: 20 questions' });
  const progress = page.getByTestId('quiz-progress');
  await page.goto(TOPIC);
  await quiz.click();
  expect(await answerRight(page, MCQS[0])).toBe(200);
  await expect(progress).toContainText('1 of 20');

  await page.locator('main a[href="/exams/cultural-knowledge/symbols"]').click();
  await page.locator('main a[href="/exams/cultural-knowledge"]').click();
  await page.locator('main a[href="/exams/cultural-knowledge/history"]').click();
  await quiz.click();
  await expect(progress).toContainText('0 of 20');
  const others = parse(readFileSync('content/cultural/history.yaml', 'utf8')).questions;
  expect(await answerRight(page, others.find((q: { type: string }) => q.type === 'mcq'))).toBe(200);
  await expect(progress).toContainText('1 of 20');

  // Straight from one quiz to the other, as from the browser's list of visited pages: the page itself stays.
  await page.evaluate(() => history.go(-4));
  await expect(page).toHaveURL(`${TOPIC}/quiz`);
  await expect(progress).toContainText('1 of 20');
  await expect(page.getByTestId('feedback')).toHaveCount(0);
});
