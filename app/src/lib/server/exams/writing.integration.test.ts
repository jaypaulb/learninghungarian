import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiAvailable, chat } from '$lib/server/ai/provider';
import { getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { getDb } from '$lib/server/db';
import { examAttempts, users } from '$lib/server/db/schema';
import { MAX_TEXT } from '$lib/engine/exam-rules';
import { changeAttempt, getAttempt, requirePaper, saveAnswers, startAttempt, startSection } from '.';
import { markWriting, MAX_EXAM_PROMPT_BYTES, promptFor } from './writing';
import { messagesFor } from '$lib/server/ai/writing';

vi.mock('$lib/server/ai/provider', async (original) => ({
  ...(await original<typeof import('$lib/server/ai/provider')>()),
  aiAvailable: vi.fn(),
  chat: vi.fn()
}));

const EXAM = 'fixture-writing';
const score = { score: 3, why: 'why' };
const scores = { formalAccuracy: score, writtenAccuracy: score, vocabulary: score, style: score, communicativeEffectiveness: score };
const reply = (text: string) => ({ text, inputTokens: 1, outputTokens: 1, provider: 'mock' });
const good = reply(JSON.stringify({ corrections: [], praise: 'p', scores }));

async function finished(aiShown = true, forum = 'Sziasztok!') {
  const user = await getOrCreateUserByEmail(`exam-w-${randomUUID()}@example.com`);
  const id = await startAttempt(user.id, await requirePaper(EXAM), aiShown);
  await changeAttempt(user.id, EXAM, id, (_a, s, close) => void (s && close()));
  await changeAttempt(user.id, EXAM, id, (a, s, close) => {
    startSection(a.state, s!, aiShown);
    saveAnswers(a, s!, { advice: 'Szia!', forum }, { advice: 1, forum: 1 });
    close();
  });
  return { user: user.id, id, scores: async () => (await getAttempt(user.id, EXAM, id)).scores! };
}

describe.skipIf(!process.env.DATABASE_URL)('marking an exam', () => {
  beforeAll(() => {
    execFileSync('node', ['scripts/import-content.js'], { env: { ...process.env, CONTENT_DIR: 'content', IMPORT_DRAFTS: '1' } });
  });
  beforeEach(() => {
    vi.mocked(aiAvailable).mockReset().mockResolvedValue(true);
    vi.mocked(chat).mockReset().mockResolvedValue(good);
  });

  it('marks each task once', async () => {
    const a = await finished();
    await markWriting(a.user, EXAM, a.id);
    await markWriting(a.user, EXAM, a.id);
    expect(chat).toHaveBeenCalledTimes(2);
    expect((await a.scores()).sections[1]).toMatchObject({ available: true, got: 15 });
    await getDb().delete(users).where(eq(users.id, a.user));
  });

  it('does not pay again after a failure until the learner asks', async () => {
    const a = await finished();
    vi.mocked(chat).mockResolvedValue(reply('not json'));
    await markWriting(a.user, EXAM, a.id);
    const calls = vi.mocked(chat).mock.calls.length;
    await markWriting(a.user, EXAM, a.id); // a second tab that was waiting
    expect(chat).toHaveBeenCalledTimes(calls);
    vi.mocked(chat).mockResolvedValue(good);
    await markWriting(a.user, EXAM, a.id, true);
    expect((await a.scores()).sections[1].available).toBe(true);
    await getDb().delete(users).where(eq(users.id, a.user));
  });

  it('pays once when a waiting tab and two retries arrive together', async () => {
    const a = await finished();
    vi.mocked(chat).mockResolvedValue(reply('not json'));
    await markWriting(a.user, EXAM, a.id);
    vi.mocked(chat)
      .mockClear()
      .mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(good), 400)));
    const pause = () => new Promise((resolve) => setTimeout(resolve, 150));
    // The test holds the row, so that the two queue for it in this order: the tab that was waiting first.
    let waiting!: Promise<unknown>, retry!: Promise<unknown>;
    await getDb().transaction(async (tx) => {
      await tx.select().from(examAttempts).where(eq(examAttempts.id, a.id)).for('update');
      waiting = markWriting(a.user, EXAM, a.id);
      await pause();
      retry = markWriting(a.user, EXAM, a.id, true);
      await pause();
    });
    await pause();
    const again = markWriting(a.user, EXAM, a.id, true);
    await Promise.all([waiting, retry, again]);
    expect(chat).toHaveBeenCalledTimes(2); // one a task
    await getDb().delete(users).where(eq(users.id, a.user));
  });

  it('drops a quotation of half a letter, and is not left marking', async () => {
    const a = await finished(true, 'Szia 😀');
    const corrections = [{ original: '\ud83d', corrected: 'x', reason: 'r', skill: null }];
    vi.mocked(chat).mockResolvedValue(reply(JSON.stringify({ corrections, praise: 'p', scores })));
    await markWriting(a.user, EXAM, a.id);
    const stored = await a.scores();
    expect(stored.writing!.forum.corrections).toEqual([]);
    expect(stored.marking).toBeUndefined();
    await getDb().delete(users).where(eq(users.id, a.user));
  });

  it('keeps the longest possible prompt under its limit', async () => {
    const paper = await requirePaper(EXAM);
    for (const task of paper.sections[1].payload.tasks!) {
      const long = (n: number) => '"'.repeat(n);
      const worst = { ...task, task: long(100), prompt: { en: long(500), hu: long(500) }, points: Array(6).fill({ en: long(200), hu: long(200) }) };
      const bytes = Buffer.byteLength(JSON.stringify(messagesFor(promptFor(paper, worst), long(MAX_TEXT))));
      expect(bytes).toBeLessThan(MAX_EXAM_PROMPT_BYTES);
    }
  });

  it('deletes with the account', async () => {
    const a = await finished();
    await getDb().delete(users).where(eq(users.id, a.user));
    expect(await getDb().select().from(examAttempts).where(eq(examAttempts.id, a.id))).toEqual([]);
  });
});
