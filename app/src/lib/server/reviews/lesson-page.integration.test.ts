import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { getDb } from '$lib/server/db';
import { contentBlocks, exerciseProgress, exercises, lessons, modules, reviewQueueItems } from '$lib/server/db/schema';
import { recordAttempt } from '$lib/server/progress/record-attempt';
import { deleteUserById, getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import { syncReviewItems } from '../../../../scripts/review-items.mjs';
import { load } from '../../../routes/learn/[lessonId]/+page.server';
import { recordReview, nextItem } from './queue';
import { setRole } from './reviewers';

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
  // Nothing of the lesson stays behind: the other tests and the pages read the same database.
  let userId = '';
  afterAll(async () => {
    rmSync(root, { recursive: true, force: true });
    if (userId) await deleteUserById(userId);
    const db = getDb();
    const mine = sql`(SELECT id FROM exercises WHERE lesson_id = ${lessonId})`;
    await db.execute(sql`DELETE FROM exercise_tags WHERE exercise_id IN ${mine}`);
    await db.execute(sql`DELETE FROM exercise_srs_items WHERE exercise_id IN ${mine}`);
    await db.delete(exercises).where(eq(exercises.lessonId, lessonId));
    await db.delete(contentBlocks).where(eq(contentBlocks.lessonId, lessonId));
    await db.delete(lessons).where(eq(lessons.id, lessonId));
    await db.delete(modules).where(eq(modules.id, moduleId));
    await db.execute(sql`DELETE FROM srs_items WHERE id = ${`vocab:t-${run}`}`);
    await db.delete(reviewQueueItems).where(eq(reviewQueueItems.ownerId, lessonId));
  });

  it('shows only the exercises it was last imported with, and claims no more than it shows', async () => {
    const page = async () => (await load({ params: { lessonId }, locals: { user: null } } as never)) as { lesson: { status: string }; exercises: { id: string }[] };
    const user = await getOrCreateUserByEmail(`lesson-${randomUUID()}@example.com`);
    userId = user.id;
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
});
