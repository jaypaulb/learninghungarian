// A complete ECL A2 paper from start to result, answered from its own answer key.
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
const paper = parse(readFileSync(file('../content/exams/ecl/a2-paper-1.yaml'), 'utf8')) as { id: string; sections: Section[] };
const section = (id: string) => paper.sections.find((s) => s.id === id)!;
const items = (id: string) => section(id).parts!.flatMap((p) => p.items);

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
async function answer(page: Page, id: string, wrong: string[]) {
  for (const [n, { id: itemId, type, payload }] of items(id).entries()) {
    const box = page.locator(`[data-item="${itemId}"]`);
    const miss = wrong.includes(itemId);
    if (type === 'mcq') await box.getByRole('radio').nth(miss ? (payload.correctIndex! + 1) % 3 : payload.correctIndex!).check();
    else if (type === 'dropdown') await box.getByRole('combobox').selectOption(miss ? payload.options!.find((o) => o !== payload.correct)! : payload.correct!);
    else await box.getByRole('textbox').fill(miss ? 'nem tudom' : n % 2 ? payload.accept![0] : payload.answer!);
  }
}

test('an ECL A2 paper from start to result, with reading and listening scored', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'X-Forwarded-User': `e2e-ecl-a2-${crypto.randomUUID()}@example.com` });
  await page.goto('/exams');
  await page.getByRole('link', { name: 'ECL A2 mock exam 1' }).click();
  await page.goto(`/exams/${paper.id}/run`);
  await waitForHydration(page);

  await start(page, 'Start the exam');
  await expect(page.locator('[data-item]')).toHaveCount(20);
  await answer(page, 'reading', ['r1-1', 'r2-10']);
  await expectNoA11yViolations(page);
  await shots(page, 'E04', 'reading', page.locator('[data-item="r2-1"]'));
  await finish(page);

  await start(page, /^Start “Writing”/);
  for (const [i, task] of section('writing').tasks!.entries()) await page.getByLabel(`Your text for task ${i + 1}`).fill(task.model);
  await finish(page);

  await start(page, /^Start “Listening”/);
  await expect(page.locator('[data-item]')).toHaveCount(20);
  await expect(page.getByTestId('plays-left')).toHaveText(['2 of 2 plays left', '2 of 2 plays left']);
  expect(await page.content()).not.toContain('Kiss Anna'); // the transcript is for the result page only
  // The paper's clips are not in git: a committed one stands in. exams.spec.ts tests that the server counts plays.
  const clip = readFileSync(file('../static/audio/f/526ed49fbdaa7a247960.mp3'));
  await page.route('**/run/play', (route) => route.fulfill({ contentType: 'audio/mpeg', headers: { 'X-Plays-Used': '1' }, body: clip }));
  await page.getByRole('button', { name: 'Play the recording' }).first().click();
  await expect(page.getByTestId('plays-left').first()).toHaveText('1 of 2 plays left');
  await answer(page, 'listening', ['l1-1', 'l1-2', 'l2-10']);
  await expectNoA11yViolations(page);
  await shots(page, 'E04', 'listening', page.locator('[data-item="l1-1"]'));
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
  await shots(page, 'E04', 'results', page.locator('[data-section="reading"]'));
});
