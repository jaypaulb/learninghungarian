// The help page is the product manual. Each picture is taken here, after doing what its section says,
// on a copy of the built app set up as on the live site: production mode, no area switched on, no AI.
import { randomUUID } from 'node:crypto';
import { copyFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { startApp } from './helpers/app';
import { expectWithinBudget } from './helpers/perf';
import { fakePron, sayItDrill, sayWord, toneMicrophone } from './helpers/say-it';
import { shots } from './helpers/screens';
import { startedEarlier } from './helpers/session';
import { rightAnswer } from './helpers/drill';
import { fakeNlp } from './helpers/nlp';
import { answerByEar, testAudio } from './helpers/by-ear';

const PW = 'correct horse battery';
const LESSON = '/learn/a1-alphabet';
const email = (name: string) => `${name}-${crypto.randomUUID()}@example.com`;

let site: Awaited<ReturnType<typeof startApp>>;
test.beforeAll(async () => {
  site = await startApp({
    NODE_ENV: 'production',
    IMPORT_DRAFTS: undefined,
    PUBLIC_FEATURES: 'offline', // no area of the menu: saving pages for use without a connection
    AI_PROVIDER: undefined,
    ANTHROPIC_API_KEY: undefined,
    AI_BASE_URL: undefined
  });
});
test.afterAll(() => void site?.app.kill());

/** Saves the pictures for the pull request, and the copies that the page shows. */
async function picture(page: Page, name: string, centre?: Locator, packageId = 'L0', open?: () => Promise<unknown>) {
  await shots(page, packageId, name, centre, open);
  for (const width of [390, 1280]) {
    const file = `${name}-${width}.png`;
    copyFileSync(
      fileURLToPath(new URL(`../../docs/screens/${packageId}/${file}`, import.meta.url)),
      fileURLToPath(new URL(`../src/routes/help/screens/${file}`, import.meta.url))
    );
  }
}

const exercise = (page: Page, n: number) => page.locator(`[data-exercise-id="a1-alphabet-ex${n}"]`);
const answer = (page: Page) => exercise(page, 1).getByRole('button', { name: "like English 'sh'" }).click();

async function submit(page: Page, path: '/signup' | '/login', address: string) {
  await page.goto(site.url + path);
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: path === '/signup' ? 'Create an account' : 'Sign in' }).click();
  await page.waitForURL('**/learn');
}

/** A wrong answer makes the exercise's words due for review at once. */
const fail = async (page: Page, exerciseId: string) =>
  expect(
    (await page.request.post(`${site.url}/api/attempts`, { headers: { Origin: site.url }, data: { exerciseId, result: 'wrong' } })).ok()
  ).toBeTruthy();

test('manual: menu, lessons, voice and checkpoints, as a visitor', async ({ page }) => {
  await page.goto(site.url);
  const menu = page.getByRole('navigation', { name: 'Main' });
  for (const name of ['Today', 'Learn', 'Review', 'Tutor']) await expect(menu.getByRole('link', { name })).toBeVisible();

  await page.goto(site.url + LESSON);
  await answer(page);
  await expect(exercise(page, 1)).toContainText('Correct!');
  await picture(page, 'lessons', exercise(page, 1));

  await page.goto(`${site.url}/learn/a1-vowel-harmony`);
  const word = page.locator('[data-at]').getByText('házban', { exact: true }).first();
  await word.click();
  await expect(page.getByTestId('word-popover')).toContainText('house');
  await picture(page, 'words', word, 'W06');

  await page.goto(`${site.url}/learn/a1-greetings`);
  await page.getByRole('button', { name: 'Male voice', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Male voice', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('audio').first()).toHaveAttribute('src', /\/audio\/m\//);
  await picture(page, 'voice');

  await page.goto(`${site.url}/learn`);
  await page.getByRole('link', { name: 'A1 checkpoint' }).click();
  await expect(page.getByText('First attempt counts')).toBeVisible();
  await picture(page, 'checkpoint');

  await page.goto(`${site.url}/credits`);
  await expect(page.getByRole('row', { name: /Wiktionary/ })).toBeVisible();
  await picture(page, 'credits');

  await page.getByRole('contentinfo').getByRole('link', { name: 'Changelog' }).click();
  await expect(page.getByRole('heading', { name: 'Changelog' })).toBeVisible();
  await picture(page, 'changelog', undefined, 'X08');
});

test('manual: a visitor’s answers and the account', async ({ page }) => {
  const address = email('learner');
  await submit(page, '/signup', address);
  await fail(page, 'a1-alphabet-ex4');
  await page.goto(`${site.url}/account`);
  await expect(page.getByText('Delete my account')).toBeVisible();
  expect((await (await page.request.get(`${site.url}/account/export`)).json()).attemptLog).toHaveLength(1);
  await picture(page, 'account', page.getByText('Delete my account'));

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(`${site.url}/`);
  await page.goto(site.url + LESSON);
  await answer(page);
  await expect(page.getByTestId('done')).toHaveCount(1);
  await submit(page, '/login', address);
  await page.goto(site.url + LESSON); // the question is on every page; /learn would show the draft test lesson
  await expect(page.getByText('Add it to your account?')).toBeVisible();
  await picture(page, 'visitor');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('Add it to your account?')).toBeHidden();
  expect((await (await page.request.get(`${site.url}/account/export`)).json()).attemptLog).toHaveLength(2);

  await page.goto(`${site.url}/account`);
  await page.getByText('Delete my account').click();
  await page.getByRole('button', { name: 'Really delete' }).click();
  await page.waitForURL(`${site.url}/`);
  await page.goto(`${site.url}/account`);
  await expect(page).toHaveURL(/\/login$/);
});

test('manual: Today, review, the can-do list and the tutor, signed in', async ({ page }) => {
  await submit(page, '/signup', email('reader'));
  for (const n of [1, 2, 3, 4]) await fail(page, `a1-alphabet-ex${n}`);
  await page.goto(site.url);
  await expect(page.getByTestId('card-lesson')).toContainText('Continue where you left off');
  await expect(page.getByTestId('card-review')).toBeVisible();
  await expect(page.getByTestId('step-lesson')).toContainText('exercises 5 to ');
  await picture(page, 'today', undefined, 'P16');

  await page.getByRole('link', { name: 'Start' }).click();
  await page.waitForURL('**/review?**');
  await page.getByRole('button', { name: 'flip review card' }).click();
  await page.getByRole('button', { name: 'Knew it' }).click();
  const bar = page.getByTestId('session-bar');
  await bar.getByRole('link', { name: 'Next' }).click();
  await expect(page.locator('#continue')).toBeFocused();
  await expect(bar).toContainText('Step 2 of 2');
  await picture(page, 'session', exercise(page, 5), 'P16');
  await exercise(page, 5).getByRole('button').last().click();
  await startedEarlier(page, 14);
  await bar.getByRole('link', { name: 'Finish' }).click();
  await expect(page.getByTestId('session-summary')).toContainText('14 minutes');
  await picture(page, 'session-end', undefined, 'P16');
  await page.goto(`${site.url}/progress`);
  await expect(page.getByTestId('progress-minutes-in-total')).not.toHaveText('0');
  await picture(page, 'progress', undefined, 'X02');
  await fail(page, 'a1-alphabet-ex4'); // a card for the review page

  await page.goto(`${site.url}/review`);
  await page.getByRole('button', { name: 'flip review card' }).click();
  for (const name of ["Didn't know", 'Hard', 'Knew it', 'Easy']) await expect(page.getByRole('button', { name })).toBeVisible();
  await picture(page, 'review');
  await page.getByRole('button', { name: 'Knew it' }).click();
  await expect(page.getByTestId('review-done')).toBeVisible();

  await page.goto(`${site.url}/can-do`);
  const boxes = page.getByRole('checkbox');
  for (const n of [0, 1]) {
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/can-do') && r.ok());
    await boxes.nth(n).check();
    await saved;
  }
  await page.reload();
  await expect(boxes.nth(1)).toBeChecked();
  await picture(page, 'can-do');

  await page.goto(`${site.url}/tutor`);
  await expect(page.getByTestId('tutor-unavailable')).toBeVisible();
});

test('manual: the placement test', async ({ page }) => {
  await page.goto(`${site.url}/placement`);
  await page.getByRole('button', { name: 'Start the test' }).click();
  // The test starts at A2: three it does not know there, then three at A1.
  for (let i = 1; i <= 6; i++) {
    await expect(page.getByRole('heading', { name: `Question ${i}` })).toBeVisible();
    await page.getByRole('button', { name: 'I don’t know' }).click();
  }
  await expect(page.getByTestId('placement-result')).toContainText('You can start at A1');
  await picture(page, 'placement', undefined, 'P15');
});

// The site refuses its mock in production, so a stand-in answers as a model would.
test('manual: the tutor and writing, with the AI on', async ({ page }) => {
  const TEXT = 'Jó napot! Anna vagyok. Angol vagyok, de most Budapestben lakom. Tanár vagyok egy iskolában. Szeretem a kávét és a könyveket. Hétvégén sokat sétálok a parkban. Egy kicsit beszélek magyarul, és most tanulok. Viszontlátásra!';
  const marked = {
    corrections: [{ original: 'Budapestben', corrected: 'Budapesten', reason: 'Budapest takes the -n ending, not -ban or -ben.', skill: null }],
    praise: 'Your sentences are short and clear, and every point of the task is there.'
  };
  const model = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const marking = JSON.parse(body).messages.at(-1).content.startsWith('{"task"');
      const content = marking
        ? JSON.stringify(marked)
        : 'Use -ban or -ben for “in”. A házban (in the house) takes -ban, because ház has a back vowel. A kertben (in the garden) takes -ben, because kert has a front vowel.';
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise<void>((done) => model.listen(0, '127.0.0.1', done));
  const route = { provider: 'openai-compat', model: 'stand-in', baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}` };
  const { url, app } = await startApp({
    NODE_ENV: 'production',
    IMPORT_DRAFTS: undefined,
    PUBLIC_FEATURES: 'write',
    AI_PROVIDER: undefined,
    AI_ROUTES: JSON.stringify({ tutor_chat: route, writing_feedback: route })
  });
  try {
    await page.goto(`${url}/signup`);
    await page.getByLabel('Email').fill(email('ai'));
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.waitForURL('**/learn');
    await page.goto(`${url}/tutor`);
    await page.getByLabel('message').fill('When is it -ban and when -ben?');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('chat-log')).toContainText('A kertben');
    await picture(page, 'tutor');

    await page.goto(`${url}/write/a1-introduce-yourself`);
    await page.getByLabel('Your text in Hungarian').fill(TEXT);
    await page.getByRole('button', { name: 'Submit' }).click();
    await page.getByTestId('marked-text').getByRole('button', { name: 'Budapestben' }).click();
    await expect(page.getByTestId('correction')).toContainText('Budapesten');
    await picture(page, 'write', page.getByTestId('correction'), 'S05');
  } finally {
    app.kill();
    model.close();
  }
});

test('manual: practice', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: 'practice' });
  try {
    await page.goto(`${url}/signup`);
    await page.getByLabel('Email').fill(email('practice'));
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.waitForURL('**/learn');
    const accountId = (await (await page.request.get(`${url}/account/export`)).json()).user.id;
    for (const result of ['correct', 'wrong', 'correct', 'correct', 'accent']) {
      const saved = await page.request.post(`${url}/api/attempts`, { headers: { Origin: url }, data: { ref: 'drill:drill-inessive:i-am:bolt', result, eventId: randomUUID(), accountId } });
      expect(saved.ok()).toBeTruthy();
    }
    await page.goto(`${url}/practice`);
    await expect(page.getByTestId('suggested')).toBeVisible();
    await expect(page.getByText(/your score is \d+%/).first()).toBeVisible();
    await picture(page, 'practice', undefined, 'P06');

    await page.goto(`${url}/practice/drill-inessive`);
    await page.getByLabel('answer').fill(await rightAnswer(page));
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('solution')).toBeVisible();
    await picture(page, 'drill', undefined, 'P03');

    await testAudio(page);
    await expect(async () => {
      await page.goto(`${url}/practice/drill-prices-by-ear`);
      await expect(page.locator('[data-exercise-type]')).toHaveAttribute('data-exercise-type', 'listening', { timeout: 100 });
    }).toPass();
    await answerByEar(page);
    await expect(page.getByTestId('solution')).toBeVisible();
    await picture(page, 'by-ear', undefined, 'P06');
  } finally {
    app.kill();
  }
});

// Each kind of hint is a setting of its own, and so is the practice area: a lesson has speaking exercises without it.
for (const [name, words, sentences, features] of [
  ['words alone', ['e/é'], [], 'practice'],
  ['sentences alone', [], ['e/é'], 'practice'],
  ['both, without the practice area', ['e/é'], ['e/é'], '']
] as const) {
  test(`help describes the hints that are on: ${name}`, async ({ page }) => {
    const pron = await fakePron({}, { words: [...words], sentences: [...sentences] });
    const { url, app } = await startApp({ PUBLIC_FEATURES: features, PRON_BASE_URL: pron.url });
    try {
      await page.goto(`${url}/help`);
      for (const [id, there] of [['say-it', words.length && features], ['say-sentence', sentences.length]] as const) {
        await expect(page.locator(`h2#${id}`)).toHaveCount(there ? 1 : 0);
        await expect(page.locator(`main nav a[href="#${id}"]`)).toHaveCount(there ? 1 : 0);
      }
    } finally {
      app.kill();
      pron.close();
    }
  });
}

test('manual: a hint on a sentence', async ({ page }) => {
  const pron = await fakePron({ remark: { word: 'kilenc', sound: 'e', heard: 'é' } }, { words: [] });
  const { url, app } = await startApp({ PRON_BASE_URL: pron.url });
  try {
    await page.setExtraHTTPHeaders({ 'X-Forwarded-User': email('help-say-sentence') });
    await page.goto(`${url}/help`);
    await expect(page.getByText('The only sounds it knows in a sentence are e/é.')).toBeVisible();
    await page.goto(url + LESSON);
    await toneMicrophone(page);
    await page.evaluate(() => {
      const send = window.fetch;
      window.fetch = (to, init) => {
        if (init?.body instanceof FormData) init.body.set('mockTranscript', 'Nyolc, kilenc, tíz.'); // for the picture
        return send(to, init);
      };
    });
    await exercise(page, 10).getByTestId('record').click();
    await page.waitForTimeout(700); // record something
    await exercise(page, 10).getByTestId('stop').click();
    await expect(exercise(page, 10).getByTestId('sound-hint')).toContainText('In kilenc, the e sounded like é.');
    await expect(exercise(page, 10)).not.toContainText('MOCK_TRANSCRIPT');
    await picture(page, 'say-sentence', exercise(page, 10), 'Z03');
  } finally {
    app.kill();
    pron.close();
  }
});

test('manual: saying the words of a sound pair', async ({ page }) => {
  const drill = await sayItDrill();
  const pron = await fakePron({ other: true });
  const { url, app } = await startApp({ PUBLIC_FEATURES: 'practice', PRON_BASE_URL: pron.url });
  try {
    await page.setExtraHTTPHeaders({ 'X-Forwarded-User': email('help-say-it') });
    await page.goto(`${url}/help`);
    await expect(page.getByRole('heading', { name: 'Saying the words of a sound pair' })).toBeVisible();
    await expect(page.getByText('It is a hint, not a mark.')).toBeVisible();
    await expect(page.getByText('The only sounds it knows are e/é, s/sz.')).toBeVisible();
    await sayWord(page, url + drill.path);
    await expect(page.getByTestId('say-it-hint')).toContainText('This sounded like');
    await picture(page, 'say-it', page.getByTestId('say-it'), 'Z03');
  } finally {
    app.kill();
    pron.close();
    await drill.remove();
  }
});

test('manual: reading your own text', async ({ page }) => {
  const nlp = await fakeNlp();
  const { url, app } = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: 'read', NLP_BASE_URL: nlp.url });
  try {
    await page.goto(`${url}/signup`);
    await page.getByLabel('Email').fill(email('help-paste'));
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.waitForURL('**/learn');
    await page.goto(`${url}/help`);
    await expect(page.getByRole('heading', { name: 'Reading your own text' })).toBeVisible();
    await page.goto(`${url}/read/paste`);
    await page.getByLabel('Your Hungarian text').fill('Ez a kávé nagyon finom!\nMost jövök haza a boltból.');
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    const word = page.getByTestId('tap').locator('[data-at]', { hasText: /^kávé$/ });
    await word.click();
    await expect(page.getByTestId('word-popover')).toContainText('coffee');
    await picture(page, 'paste', word, 'R18');
  } finally {
    app.kill();
    nlp.close();
  }
});

test('manual: the speaking part of a mock exam', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: 'exams', AI_PROVIDER: undefined, ANTHROPIC_API_KEY: undefined, AI_BASE_URL: undefined });
  try {
    await page.goto(`${url}/signup`);
    await page.getByLabel('Email').fill(email('help-exam'));
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.waitForURL('**/learn');
    await page.goto(`${url}/exams/sample-speaking/run`);
    await page.getByRole('button', { name: 'Start the exam' }).click();
    await expect(page.getByTestId('speaking-practice')).toBeVisible();
    await picture(page, 'exam-speaking', undefined, 'E08');
    await page.goto(`${url}/help`);
    await expect(page.getByRole('heading', { name: 'Mock exams', exact: true })).toBeVisible();
  } finally {
    app.kill();
  }
});

test('manual: the exam pages and the study plan', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: 'exams,read,grammar,practice', AI_PROVIDER: undefined, ANTHROPIC_API_KEY: undefined, AI_BASE_URL: undefined });
  try {
    await page.goto(`${url}/exams/about/ecl`);
    await picture(page, 'exam-page', undefined, 'E09');
    await page.goto(`${url}/exams`);
    await expect(page.getByRole('link', { name: 'ECL A2 mock exam 1' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Cultural knowledge mock exam 5' })).toBeVisible();
    await picture(page, 'exam-hub', undefined, 'L5');
    await page.goto(`${url}/signup`);
    await page.getByLabel('Email').fill(email('help-plan'));
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.waitForURL('**/learn');
    await page.goto(`${url}/exams/plan`);
    await page.getByLabel('Course level to reach').selectOption('B1');
    await page.getByLabel('ECL exam date').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Save the plan' }).click();
    await expect(page.getByTestId('plan')).toContainText('On pace for');
    await picture(page, 'planner', undefined, 'E09');
    await page.goto(url);
    await expect(page.getByTestId('pace')).toContainText('On pace for');
    await picture(page, 'pace-line', undefined, 'E09');
    await page.goto(`${url}/help`);
    await expect(page.getByRole('heading', { name: 'Study plan' })).toBeVisible();
    await expectNoA11yViolations(page);
  } finally {
    app.kill();
  }
});

test('manual: the cultural knowledge exam', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: 'exams,read' });
  try {
    await page.goto(`${url}/exams/cultural-knowledge/symbols`);
    await picture(page, 'cultural-topic', undefined, 'E03');
    await page.goto(`${url}/help`);
    await expect(page.getByRole('heading', { name: 'The cultural knowledge exam', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Study for the cultural knowledge exam' }).click();
    await expect(page.locator('[data-topic]')).toHaveCount(6);
    await page.goto(`${url}/signup`);
    await page.getByLabel('Email').fill(email('help-mock'));
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.waitForURL('**/learn');
    await page.goto(`${url}/help`);
    await page.getByRole('region', { name: 'Mock exams for the cultural knowledge exam' }).getByRole('link', { name: 'mock exams' }).click();
    await page.getByRole('link', { name: 'Cultural knowledge mock exam 1' }).click();
    await page.goto(`${url}/exams/cultural-mock-1/run`);
    await page.getByRole('button', { name: 'Start the exam' }).click();
    await expect(page.getByRole('button', { name: 'Befejezem a vizsgát' })).toBeEnabled();
    await picture(page, 'cultural-mock', undefined, 'L5');
  } finally {
    app.kill();
  }
});

// Drafts on: until the first story is published there is only the fixture to show.
test('manual: reading a story', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', PUBLIC_FEATURES: 'read' });
  try {
    await page.goto(`${url}/read/story-reader-test`);
    const hidden = page.getByRole('button', { name: /tap to check/ });
    await expect(hidden.first()).toBeVisible();
    await picture(page, 'read', hidden.first(), 'R03');
    // The second word of the first sentence, held where it is said.
    await page.getByRole('button', { name: 'Play sentence 1', exact: true }).click();
    await page.locator('audio').evaluate((a: HTMLAudioElement) => void (a.playbackRate = 0.07));
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.locator('audio').evaluate((a: HTMLAudioElement) => void (a.currentTime = 0.8));
    await expect(page.locator('#s1 [data-speaking]')).toHaveCount(1);
    await picture(page, 'read-along', page.locator('#s1'), 'Z10');
    await expect(page.locator('#s1 [data-speaking]')).toHaveCount(1);
    const notes = page.getByRole('complementary', { name: 'Story notes' });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(notes.locator('[lang="hu"]')).toHaveText('néni');
      await expect(notes).toContainText('a polite word for an older woman');
      await notes.scrollIntoViewIfNeeded();
      await expect(notes).toBeInViewport({ ratio: 1 });
    }
    await picture(page, 'story-notes', notes, '339');
    await page.goto(`${url}/help`);
    await expect(page.getByRole('heading', { name: 'Reading a story' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Story notes' })).toContainText('below the last sentence');
  } finally {
    app.kill();
  }
});

test('manual: a real-life dialogue', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', PUBLIC_FEATURES: 'read' });
  try {
    await page.goto(`${url}/read/story-dialogue-test`);
    await page.getByRole('button', { name: 'Male voice', exact: true }).click(); // the one at the top: the bar has none
    await picture(page, 'dialogues', undefined, 'R13');
    await page.goto(`${url}/help`);
    await expect(page.getByRole('heading', { name: 'Real-life dialogues' })).toBeVisible();
  } finally {
    app.kill();
  }
});

test('manual: reading aloud to a child', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', PUBLIC_FEATURES: 'read' });
  try {
    await page.goto(`${url}/read/story-picture-test`);
    await page.getByRole('button', { name: 'Reading aloud' }).click();
    const picture1 = page.getByRole('dialog').getByRole('img');
    // Not in git: pull the pictures (npm run assets:pull -- img) before retaking this one.
    await expect.poll(() => picture1.evaluate((e: HTMLImageElement) => e.complete)).toBe(true);
    await picture(page, 'reading-aloud', undefined, 'R10');
    await page.goto(`${url}/help`);
    await expect(page.getByRole('heading', { name: 'Reading aloud to a child' })).toBeVisible();
  } finally {
    app.kill();
  }
});

test('manual: after a story', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', PUBLIC_FEATURES: 'read' });
  try {
    await page.goto(`${url}/signup`);
    await page.getByLabel('Email').fill(email('help-story'));
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.waitForURL('**/learn');
    await page.goto(`${url}/read/story-ending-test`);
    const words = page.getByTestId('story-words');
    await words.getByRole('button', { name: /^Add to my review/ }).first().click();
    await expect(words.getByRole('button', { name: /In your review/ })).toHaveCount(1);
    await picture(page, 'after-story', words, 'R19');
    await page.goto(`${url}/help`);
    await expect(page.getByRole('heading', { name: 'After a story' })).toBeVisible();
  } finally {
    app.kill();
  }
});

test('manual: dictation and shadowing', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', PUBLIC_FEATURES: 'read' });
  try {
    await testAudio(page);
    await page.goto(`${url}/read/story-reader-test/dictation`);
    await page.getByLabel('What you hear').fill('Jo napot kívánok! Egy almát kérek. Köszönöm!');
    await page.getByRole('button', { name: 'Check' }).click();
    await expect(page.getByTestId('marked')).toBeVisible();
    await picture(page, 'dictation', undefined, 'R17');
    await page.goto(`${url}/read/story-reader-test/shadow`);
    await expect(page.getByRole('button', { name: '● Record' })).toBeEnabled();
    await picture(page, 'shadowing', undefined, 'R17');
    await page.goto(`${url}/help`);
    for (const name of ['Dictation', 'Shadowing']) await expect(page.getByRole('heading', { name })).toBeVisible();
  } finally {
    app.kill();
  }
});

test('manual: the end of a lesson', async ({ page }) => {
  await page.goto('/learn/a1-accusative');
  await expect(page.getByTestId('keep-going')).toBeVisible();
  await picture(page, 'keep-going', page.getByTestId('keep-going'), 'X06');
});

test('manual: downloads', async ({ page }) => {
  await page.goto('/data');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await picture(page, 'downloads', undefined, 'L6');
});

test('manual: grammar', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: 'practice,grammar' });
  try {
    await page.goto(`${url}/grammar/inessive`);
    await expect(page.getByRole('heading', { name: 'Practise this' })).toBeVisible();
    await picture(page, 'grammar', undefined, 'P10');
  } finally {
    app.kill();
  }
});

test('manual: dictionary', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: 'dictionary' });
  try {
    await page.goto(`${url}/dictionary`);
    await page.getByRole('searchbox').fill('haz');
    await expect(page.getByRole('status')).toContainText('found for “haz”');
    await picture(page, 'dictionary', undefined, 'W08');
    await page.goto(`${url}/dictionary/olvas`);
    await picture(page, 'forms', page.getByRole('table', { name: 'Present' }), 'W09');
    await page.goto(`${url}/help`);
    await expect(page.getByRole('heading', { name: 'Dictionary' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tables of forms' })).toBeVisible();
  } finally {
    app.kill();
  }
});

// The menu as it is once the dictionary and the stories are switched on, and what came with them.
test('manual: menu, saving a word and the review queue', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: 'dictionary,read' });
  const db = new pg.Client(process.env.DATABASE_URL);
  try {
    await db.connect();
    await page.goto(url);
    const menu = page.getByRole('navigation', { name: 'Main' });
    for (const name of ['Today', 'Learn', 'Read', 'Dictionary']) await expect(menu.getByRole('link', { name })).toBeVisible();
    await picture(page, 'menu', undefined, 'L2');

    const address = email('help-word');
    await page.goto(`${url}/signup`);
    await page.getByLabel('Email').fill(address);
    await page.getByLabel('Password').fill(PW);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.waitForURL('**/learn');
    await page.goto(`${url}/learn/a1-vowel-harmony`);
    const word = page.locator('[data-at]').getByText('házban', { exact: true }).first();
    const popover = page.getByTestId('word-popover');
    await word.click();
    await popover.getByRole('button', { name: 'Add to my review' }).click();
    await expect(popover.getByRole('button', { name: 'In your review' })).toBeVisible();
    await popover.getByRole('button', { name: 'I know this word' }).click();
    await expect(popover.getByRole('button', { name: 'I know this word' })).toHaveAttribute('aria-pressed', 'true');
    // Resizing and scrolling close the box.
    await picture(page, 'save-word', word, 'L1', async () => {
      if (await popover.count()) await page.keyboard.press('Escape');
      await word.click();
      await expect(popover).toBeInViewport();
      await popover.getByRole('button', { name: 'I know this word' }).scrollIntoViewIfNeeded(); // the box scrolls
    });

    expect((await db.query("UPDATE users SET role = 'reviewer' WHERE email = $1", [address])).rowCount).toBe(1);
    await page.goto(`${url}/review-queue`);
    await expect(page.getByTestId('review-item')).toBeVisible();
    await picture(page, 'review-queue', undefined, 'L2');
    await page.goto(`${url}/help`);
    for (const name of ['Saving a word', 'Checking the Hungarian']) await expect(page.getByRole('heading', { name })).toBeVisible();
  } finally {
    await db.end();
    app.kill();
  }
});

test('manual: a passkey and a recovery code sign in', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
  });
  const address = email('passkey');
  await submit(page, '/signup', address);
  await page.goto(`${site.url}/account`);
  await page.getByLabel('Current password').fill(PW);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await page.getByLabel('Name this device').fill('My phone');
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  const passkeys = page.getByTestId('passkeys');
  await expect(passkeys.getByRole('listitem')).toContainText('My phone');
  await picture(page, 'sign-in', passkeys);
  await page.getByRole('button', { name: 'Create recovery codes' }).click();
  const code = await page.getByTestId('recovery-codes').getByRole('listitem').first().innerText();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(`${site.url}/`);
  await page.goto(`${site.url}/login`);
  await page.getByRole('button', { name: 'Use a passkey' }).click();
  await page.waitForURL('**/learn');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(`${site.url}/`);
  await page.goto(`${site.url}/login/recovery`);
  await page.getByLabel('Email').fill(address);
  await page.getByLabel('Recovery code').fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL('**/account/password');
});

test('manual: explanations in another language', async ({ page }) => {
  const { url, app } = await startApp({ NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: 'languages' });
  try {
    await page.goto(url + LESSON);
    await page.getByRole('contentinfo').getByRole('button', { name: 'Deutsch' }).click();
    await expect(page.getByTestId('translation-note')).toBeVisible();
    await picture(page, 'language', exercise(page, 1), 'Z05');
    await page.goto(`${url}/help`);
    await expect(page.locator('h2#language')).toBeVisible();
  } finally {
    app.kill();
  }
  // As on the live site until it is switched on: the manual says nothing of it.
  await page.goto(`${site.url}/help`);
  await expect(page.locator('h2#language')).toHaveCount(0);
});

test.describe('with the service worker', () => {
  test.use({ serviceWorkers: 'allow' });
  test('manual: a lesson saved for offline is in the list and opens without a connection', async ({ page, context }) => {
    await submit(page, '/signup', email('offline'));
    await page.goto(site.url + LESSON);
    await page.getByRole('button', { name: /^Save for offline/ }).click();
    await expect(page.getByRole('button', { name: '✓ Saved for offline' })).toBeVisible({ timeout: 40_000 });
    await page.getByRole('link', { name: 'Your saved pages' }).click();
    await expect(page.getByTestId('saved').getByRole('listitem')).toHaveCount(1);
    await picture(page, 'offline', undefined, 'X01');
    await context.setOffline(true);
    await page.goto(site.url + LESSON);
    await expect(exercise(page, 1)).toBeVisible();
  });
});

test('/help is linked from the footer, shows every picture and is within the budget', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Help' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Help' })).toBeVisible();
  const downloads = page.getByRole('region', { name: 'Printing and downloads' });
  await expect(downloads.getByRole('link', { name: 'Downloads' })).toHaveAttribute('href', '/data');
  await expect(downloads.getByRole('link', { name: 'Anki decks' })).toHaveAttribute('href', '/data/anki');
  await expectWithinBudget(page);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const image of await page.locator('main img').all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(width);
    }
  }
  // Every contents entry has its section, and every link in the text opens.
  const hrefs = await page.locator('main a').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  for (const href of new Set(hrefs)) {
    if (href.startsWith('#')) await expect(page.locator(`h2${href}`)).toHaveCount(1);
    else expect((await page.request.get(href)).status(), href).toBe(200);
  }
});

test('/help is accessible on a phone and a desktop', { tag: '@a11y' }, async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/help');
    await expectNoA11yViolations(page);
  }
});
