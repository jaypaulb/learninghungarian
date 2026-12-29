import { describe, it, expect, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { findMistake } from '#lib/server/ai/explain.ts';
import { exerciseProgress, exercises, lessonProgress } from '#lib/server/db/schema.ts';
import { recordAttempt } from '#lib/server/progress/record-attempt.ts';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import { syncReviewItems } from '../../../../scripts/review-items.mjs';
import { load } from '../../../routes/learn/[lessonId]/+page.server';
import { POST as speech } from '../../../routes/api/speech/+server';
import { recordReview, nextItem } from './queue';
import { POST as attempts } from '../../../routes/api/attempts/+server';
import { sendAnswer, newAnswerEvent } from '#lib/engine/send-answer.ts';
import { invalidateAll } from '$app/navigation';
import { setRole } from './reviewers';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));

/** A lesson of this test's own, imported by the course type from a folder of its own. */
const run = randomUUID().slice(0, 8);
const [moduleId, lessonId] = [`t-${run}`, `t-lesson-${run}`];
const root = mkdtempSync(join(tmpdir(), 'review-lesson-'));
const course = contentTypes.find((t) => t.name === 'course')!;

const exercise = (id: string, answer: string) =>
  `  - id: ${id}\n    type: sentence_build\n    payload: { words: ["a", "b"], answer: "${answer}", translation: "English." }\n`;

async function importLesson(version: number, list: string[]) {
  const dir = join(root, 'content', 'A1', 'm');
  mkdirSync(dir, { recursive: true });
  cpSync('content/skills.yaml', join(root, 'content', 'skills.yaml'));
  writeFileSync(join(dir, '_module.yaml'), `id: ${moduleId}\ntier: A1\ntitle: Test\nposition: 999\n`);
  const base = readFileSync('content/A2/core-grammar/negation.yaml', 'utf8');
  writeFileSync(
    join(dir, 'l.yaml'),
    `id: ${lessonId}\ntitle: "Test"\nversion: ${version}\nposition: 1\nstatus: reviewed\n` +
      `${base.slice(base.indexOf('provenance:'), base.indexOf('objectives:'))}objectives: [Test]\nsources: ["x"]\n` +
      `defaultSkills: [negation]\nblocks:\n  - type: prose\n    payload: { text: "Say 'Nem kávét kérek, hanem teát ${run}.' (tea)." }\n` +
      `srsItems:\n  - id: "vocab:t-${run}"\n    payload: { front: "nincs", back: "none ${run}" }\n` +
      `exercises:\n${list.map((answer, i) => exercise(`ex${i + 1}`, answer)).join('')}`
  );
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  // The course type only: its retirement is by the owners it imports.
  try {
    const content = join(root, 'content');
    // The manifest has no clip for these sentences, and none of these exercises needs one.
    const docs = course.discover(content, { includeDrafts: false });
    await course.importAll(client as never, docs);
    await syncReviewItems(client as never, [{ type: { ...course, reviewKind: `lesson` }, docs: { ...docs } }], {
      contentDir: content,
      manifest: {}
    });
  } finally {
    await client.end();
  }
}

describe.skipIf(!process.env.DATABASE_URL)('a lesson and its label', () => {
  // Its imports retire what they do not hold, so it cannot share the other files' database.
  useOwnDatabase('lesson_page');
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('shows only the exercises it was last imported with, and claims no more than it shows', async () => {
    const page = async () => (await load({ params: { lessonId }, locals: { user: null } } as never)) as { lesson: { status: string }; exercises: { id: string }[] };
    const user = await getOrCreateUserByEmail(`lesson-${randomUUID()}@example.com`);
    await setRole(user.email, 'reviewer');
    const confirmAll = async () => {
      for (;;) {
        const item = await nextItem([], [lessonId]);
        if (!item) return;
        // The flashcard is not on the page, so the page does not wait for it.
        if (item.hu === 'nincs') return;
        expect(await recordReview(user.id, { itemId: item.id, state: item.state, verdict: 'ok' })).toBe('saved');
      }
    };

    const [one, two] = [`Egy ${run}.`, `Kettő ${run}.`];
    await importLesson(1, [one, two]);
    await recordAttempt(user.id, `${lessonId}-ex2`, 'correct');
    await confirmAll();
    expect((await page()).lesson.status).toBe('native_verified');

    await importLesson(2, [one, `Három ${run}.`]);
    expect((await page()).lesson.status).toBe('reviewed');
    await importLesson(3, [one]);
    const after = await page();
    expect(after.exercises.map((e) => e.id)).toEqual([`${lessonId}-ex1`]);
    expect(after.lesson.status).toBe('native_verified');
    // The answer to the exercise that left is still there.
    const kept = await getDb().select().from(exerciseProgress).where(eq(exerciseProgress.userId, user.id));
    expect(kept.map((p) => p.exerciseId)).toEqual([`${lessonId}-ex2`]);
  });

  it('works out completion again when an exercise leaves or returns, and takes no answer while it is gone', async () => {
    const user = await getOrCreateUserByEmail(`progress-${randomUUID()}@example.com`);
    const [one, two] = [`Négy ${run}.`, `Öt ${run}.`];
    const status = async () => (await getDb().select().from(lessonProgress).where(eq(lessonProgress.userId, user.id)))[0].status;
    const retired = `${lessonId}-ex2`;
    await importLesson(4, [one, two]);
    await recordAttempt(user.id, `${lessonId}-ex1`, 'correct');
    expect(await status()).toBe('in_progress');

    await importLesson(5, [one]);
    expect(await status()).toBe('completed');
    expect(await recordAttempt(user.id, retired, 'correct')).toBe('retired');
    expect(await getDb().select().from(exerciseProgress).where(eq(exerciseProgress.userId, user.id))).toHaveLength(1);

    await importLesson(6, [one, two]);
    expect(await status()).toBe('in_progress');
    expect(await recordAttempt(user.id, retired, 'wrong')).toBe(true);
    expect(await findMistake(user.id, retired, 'x', 'wrong')).not.toBeNull();

    await importLesson(7, [one]);
    expect(await findMistake(user.id, retired, 'x', 'wrong')).toBeNull();
    // The answer given while it was there is kept.
    expect(await getDb().select().from(exerciseProgress).where(eq(exerciseProgress.userId, user.id))).toHaveLength(2);

    // The speech route refuses it too. The type is set by hand: a speaking exercise needs audio to import.
    await getDb().update(exercises).set({ type: 'speaking', payload: { promptText: 'a', expected: 'a' } }).where(eq(exercises.id, retired));
    const body = new FormData();
    body.set('audio', new Blob(['x']));
    body.set('exerciseId', retired);
    const request = new Request('http://localhost/api/speech', { method: 'POST', body, headers: { 'content-length': '512' } });
    await expect(speech({ locals: { user }, request } as never)).rejects.toMatchObject({ status: 404 });
  });

  it('tells a learner on an old page that the exercise is gone, and takes a repeat as before', async () => {
    const user = await getOrCreateUserByEmail(`old-tab-${randomUUID()}@example.com`);
    const [one, two] = [`Hat ${run}.`, `Hét ${run}.`];
    await importLesson(8, [one, two]);
    // The page's own sender, with the route standing in for the network.
    const answers: number[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const request = new Request(new URL(url, 'http://localhost'), init);
      const res = await Promise.resolve(attempts({ locals: { user }, request } as never)).catch((e) => new Response(null, { status: e.status }));
      answers.push(res.status);
      return res;
    });
    const send = (event = newAnswerEvent(user.id)) => sendAnswer('/api/attempts', { ...event, exerciseId: `${lessonId}-ex2`, result: 'correct' });
    const event = newAnswerEvent(user.id);
    await send(event);
    await send(event); // the same submission again
    await importLesson(9, [one]);
    await send(event); // and once more, after the exercise has left
    expect(invalidateAll).not.toHaveBeenCalled();
    await send();
    expect(answers).toEqual([200, 200, 200, 409]);
    expect(invalidateAll).toHaveBeenCalledOnce();
    const [kept] = await getDb().select().from(exerciseProgress).where(eq(exerciseProgress.userId, user.id));
    expect(kept.attempts).toBe(1);
    vi.unstubAllGlobals();
  });
});
