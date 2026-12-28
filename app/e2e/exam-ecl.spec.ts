// A complete ECL paper of each level from start to result, answered from its own answer key.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { parse } from 'yaml';
import { test, expect, waitForHydration } from './helpers/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

type Item = { id: string; type: string; payload: { options?: string[]; correct?: string; correctIndex?: number; answer?: string; accept?: string[] } };
type Section = { id: string; parts?: { items: Item[] }[]; tasks?: { model: string }[] };
const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
type Paper = { id: string; title: string; sections: Section[] };
const load = (name: string) => parse(readFileSync(file(`../content/exams/ecl/${name}.yaml`), 'utf8')) as Paper;
const section = (paper: Paper, id: string) => paper.sections.find((s) => s.id === id)!;

// `transcript` is said in the listening and stands in no question. `pictures` is the package that took the pictures.
const PAPERS = [
  { level: 'A2', name: 'a2-paper-1', transcript: 'Kiss Anna', pictures: 'E04' },
  { level: 'B1', name: 'b1-paper-1', transcript: 'Kempingben még nem', pictures: 'E05' },
  { level: 'B2', name: 'b2-paper-2', transcript: 'Cserébe én javítom ki', pictures: 'E06' }
];

const start = async (page: Page, name: string | RegExp) => {
  await page.getByRole('button', { name }).click();
  await expect(page.getByTestId('clock')).toBeVisible();
  await waitForHydration(page);
};
const finish = async (page: Page) => {
  await page.getByRole('button', { name: 'Finish section' }).click();
  await page.getByRole('button', { name: 'Yes, finish this section' }).click();
};
/** Answers every item of a section rightly, except those named in `wrong`. Every other short answer is an accepted variant. */
async function answer(page: Page, { parts }: Section, wrong: string[]) {
  for (const [n, { id: itemId, type, payload }] of parts!.flatMap((p) => p.items).entries()) {
    const box = page.locator(`[data-item="${itemId}"]`);
    const miss = wrong.includes(itemId);
    if (type === 'mcq') await box.getByRole('radio').nth(miss ? (payload.correctIndex! + 1) % 3 : payload.correctIndex!).check();
    else if (type === 'dropdown') await box.getByRole('combobox').selectOption(miss ? payload.options!.find((o) => o !== payload.correct)! : payload.correct!);
    else await box.getByRole('textbox').fill(miss ? 'nem tudom' : n % 2 ? payload.accept![0] : payload.answer!);
  }
}

for (const { level, name, transcript, pictures } of PAPERS) {
  test(`an ECL ${level} paper from start to result, with reading and listening scored`, async ({ page, context }) => {
    const paper = load(name);
    await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-ecl-${name}-${crypto.randomUUID()}@example.com` });
    await page.goto('/exams');
    await page.getByRole('link', { name: paper.title }).click();
    await page.goto(`/exams/${paper.id}/run`);
    await waitForHydration(page);

    await start(page, 'Start the exam');
    await expect(page.locator('[data-item]')).toHaveCount(20);
    await answer(page, section(paper, 'reading'), ['r1-1', 'r2-10']);
    await expectNoA11yViolations(page);
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 }); // the longest options may not make a phone scroll sideways
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.setViewportSize(size);
    await shots(page, pictures, 'reading', page.locator('[data-item="r2-1"]'));
    await finish(page);

    await start(page, /^Start “Writing”/);
    for (const [i, task] of section(paper, 'writing').tasks!.entries()) await page.getByLabel(`Your text for task ${i + 1}`).fill(task.model);
    await finish(page);

    await start(page, /^Start “Listening”/);
    await expect(page.locator('[data-item]')).toHaveCount(20);
    await expect(page.getByTestId('plays-left')).toHaveText(['2 of 2 plays left', '2 of 2 plays left']);
    expect(await page.content()).not.toContain(transcript); // the transcript is for the result page only
    // The paper's clips are not in git: a committed one stands in. exams.spec.ts tests that the server counts plays.
    const clip = readFileSync(file('../static/audio/f/526ed49fbdaa7a247960.mp3'));
    await page.route('**/run/play', (route) => route.fulfill({ contentType: 'audio/mpeg', headers: { 'X-Plays-Used': '1' }, body: clip }));
    await page.getByRole('button', { name: 'Play the recording' }).first().click();
    await expect(page.getByTestId('plays-left').first()).toHaveText('1 of 2 plays left');
    await answer(page, section(paper, 'listening'), ['l1-1', 'l1-2', 'l2-10']);
    await expectNoA11yViolations(page);
    await shots(page, pictures, 'listening', page.locator('[data-item="l1-1"]'));
    await finish(page);

    await start(page, /^Start “Speaking”/);
    await finish(page);

    await page.waitForURL(/\/results\/[^?]+$/);
    await expect(page.locator('[data-section="reading"]')).toContainText('22.5 of 25 points (90%)');
    await expect(page.locator('[data-section="listening"]')).toContainText('21.25 of 25 points (85%)');
    for (const id of ['r1-1', 'r2-10', 'l1-1', 'l1-2', 'l2-10']) await expect(page.locator(`[data-review="${id}"]`)).toContainText('not right');
    await expect(page.getByText(/^Question \d+: right/)).toHaveCount(35);
    await expect(page.getByText('The recording said:')).toHaveCount(2);
    await expectNoA11yViolations(page);
    await shots(page, pictures, 'results', page.locator('[data-section="reading"]'));
  });
}
