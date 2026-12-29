import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { attemptLog, examAttempts, users } from '#lib/server/db/schema.ts';
import { exportUserData } from '#lib/server/db/user-data.ts';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { changeAttempt, requirePaper, saveAnswers, startAttempt, startSection } from '.';
import { GRACE_MS } from '#lib/engine/exam-rules.ts';

// Needs the imported fixture paper (drafts), which dev-setup.sh provides.
describe.skipIf(!process.env.DATABASE_URL)('exam attempts', () => {
  const EXAM = 'fixture-short-clock';

  it('closes a section by the server clock, scores the paper once and logs each answer once', async () => {
    const user = await getOrCreateUserByEmail(`exam-${randomUUID()}@example.com`);
    const paper = await requirePaper(EXAM);
    const id = await startAttempt(user.id, paper);
    expect(await startAttempt(user.id, paper)).toBe(id); // no second attempt while one is open

    await changeAttempt(user.id, EXAM, id, (a, s) => saveAnswers(a, s!, { beer: 'kávét' }, { beer: 1 }));
    // Move the start back, past the section's time and the grace.
    const [row] = await getDb().select().from(examAttempts).where(eq(examAttempts.id, id));
    row.state.sections.quick.startedAt = new Date(Date.now() - 60_000 - GRACE_MS - 1000).toISOString();
    await getDb().update(examAttempts).set({ state: row.state }).where(eq(examAttempts.id, id));

    const { value: next } = await changeAttempt(user.id, EXAM, id, (a, s) => {
      startSection(a.state, s!);
      return s!.id;
    });
    expect(next).toBe('once'); // the first section is closed

    // Mid-exam, with a section already closed: nothing says whether its answer was right.
    const logged = async () => (await getDb().select().from(attemptLog).where(eq(attemptLog.userId, user.id))).length;
    expect(await logged()).toBe(0);
    const out = await exportUserData(user);
    expect(out.attemptLog).toEqual([]);
    expect(out.examAttempts).toMatchObject([{ scores: null }]);
    expect(JSON.stringify(out)).not.toMatch(/correct|explanation/);

    const close = () => changeAttempt(user.id, EXAM, id, (_a, s, done) => void (s && done()));
    await close(); // the listening section
    await changeAttempt(user.id, EXAM, id, (a, s) => startSection(a.state, s!));
    const { attempt } = await close();
    await close(); // a repeat changes nothing

    expect(attempt.finishedAt).not.toBeNull();
    expect(attempt.scores!.sections.map((s) => [s.got, s.available])).toEqual([[1, true], [0, true], [0, false]]);
    expect(attempt.scores!.verdicts).toMatchObject([{ passed: false, leftOut: ['Speaking'] }]);
    const events = await getDb().select().from(attemptLog).where(eq(attemptLog.userId, user.id));
    expect(events.map((e) => [e.source, e.ref, e.result, e.answerText])).toEqual([['exam', `exam:${EXAM}:beer`, 'correct', 'kávét']]);
    await getDb().delete(users).where(eq(users.id, user.id));
  });

  it('leaves a newer answer alone when an older save arrives after it', async () => {
    const user = await getOrCreateUserByEmail(`exam-r-${randomUUID()}@example.com`);
    const id = await startAttempt(user.id, await requirePaper(EXAM));
    const save = async (value: string, revision: number) =>
      (await changeAttempt(user.id, EXAM, id, (a, s) => saveAnswers(a, s!, { beer: value }, { beer: revision }))).value;
    expect(await save('sört', 20)).toEqual([]);
    expect(await save('s', 10)).toEqual(['beer']);
    expect(await save('', 15)).toEqual(['beer']);
    const [row] = await getDb().select().from(examAttempts).where(eq(examAttempts.id, id));
    expect(row.answers).toEqual({ beer: 'sört' });
    await getDb().delete(users).where(eq(users.id, user.id));
  });

  it('keeps the answer key out of the export until the exam is over', async () => {
    const user = await getOrCreateUserByEmail(`exam-x-${randomUUID()}@example.com`);
    const id = await startAttempt(user.id, await requirePaper(EXAM));
    const exported = async () => JSON.stringify((await exportUserData(user)).examAttempts);
    expect(await exported()).not.toContain('explanation');
    const [row] = await getDb().select().from(examAttempts).where(eq(examAttempts.id, id));
    await getDb().update(examAttempts).set({ finishedAt: new Date(), state: row.state }).where(eq(examAttempts.id, id));
    expect(await exported()).toContain('explanation');
    await getDb().delete(users).where(eq(users.id, user.id));
  });

  it("does not show one learner another's attempt", async () => {
    const a = await getOrCreateUserByEmail(`exam-a-${randomUUID()}@example.com`);
    const b = await getOrCreateUserByEmail(`exam-b-${randomUUID()}@example.com`);
    const id = await startAttempt(a.id, await requirePaper(EXAM));
    await expect(changeAttempt(b.id, EXAM, id, () => {})).rejects.toMatchObject({ status: 404 });
    await getDb().delete(users).where(eq(users.id, a.id));
    await getDb().delete(users).where(eq(users.id, b.id));
  });
});
