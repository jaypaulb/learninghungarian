import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiAvailable, AiUnavailableError, chat } from '$lib/server/ai/provider';
import { getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { getDb } from '$lib/server/db';
import { exportUserData } from '$lib/server/db/user-data';
import { spell } from '$lib/server/nlp/client';
import { DAILY_SUBMISSIONS } from '$lib/writing';
import { PROMPTS } from './prompts';
import { getSubmission, SubmissionLimitError, submissionsToday, submitWriting } from './submissions';

vi.mock('$lib/server/ai/provider', async (original) => ({
  ...(await original<typeof import('$lib/server/ai/provider')>()),
  aiAvailable: vi.fn(),
  chat: vi.fn()
}));
vi.mock('$lib/server/nlp/client', () => ({ spell: vi.fn() }));

const prompt = PROMPTS.find((p) => p.id === 'b1-friend-advice')!;
const TEXT = 'Én látok a ház. Nagyon szep.';
const score = { score: 4, why: 'why' };
const scores = { formalAccuracy: score, writtenAccuracy: score, vocabulary: score, style: score, communicativeEffectiveness: score };
const good = {
  corrections: [
    { original: 'a ház', corrected: 'a házat', reason: 'The object takes -t.', skill: 'accusative' },
    { original: 'not in the text', corrected: 'x', reason: 'made up', skill: 'plural' },
    { original: 'látok', corrected: 'látom', reason: 'Definite object.', skill: 'no-such-tag' }
  ],
  praise: 'Clear.',
  scores
};
const answer = (text: string) => ({ text, inputTokens: 100, outputTokens: 50, provider: 'mock' });
const newUser = async () => (await getOrCreateUserByEmail(`writing-${randomUUID()}@example.com`)).id;
const send = async (userId: string, eventId: string = randomUUID()) =>
  (await getSubmission(userId, await submitWriting(userId, prompt, TEXT, { eventId }, true)))!;
const rows = async (userId: string, table: 'attempt_log' | 'user_skill_state' | 'ai_usage') =>
  (await getDb().execute(sql`SELECT * FROM ${sql.identifier(table)} WHERE user_id = ${userId}`)).rows;

describe.skipIf(!process.env.DATABASE_URL)('writing submissions', () => {
  it('drops a quotation of half a letter, which the database would refuse', async () => {
    const corrections = [{ original: '\ud83d', corrected: 'x', reason: 'r', skill: null }];
    vi.mocked(chat).mockResolvedValue(answer(JSON.stringify({ ...good, corrections })));
    const userId = await newUser();
    const id = await submitWriting(userId, prompt, 'Szia 😀', { eventId: randomUUID() }, true);
    expect((await getSubmission(userId, id))!.feedback).toMatchObject({ ai: 'ok', marking: { corrections: [] } });
  });

  beforeAll(() => {
    execFileSync('node', ['scripts/import-content.js'], { env: { ...process.env, CONTENT_DIR: 'content' } });
  });
  beforeEach(() => {
    vi.mocked(aiAvailable).mockReset().mockResolvedValue(true);
    vi.mocked(chat).mockReset().mockResolvedValue(answer(JSON.stringify(good)));
    vi.mocked(spell).mockReset().mockResolvedValue({ unknown: ['szep'] });
  });

  it('saves the text with its marking, drops a made-up quotation and counts the skill at half weight', async () => {
    const userId = await newUser();
    const saved = await send(userId);
    expect(saved.text).toBe(TEXT);
    expect(saved.feedback).toMatchObject({ ai: 'ok', spelling: ['szep'] });
    expect(saved.feedback!.marking!.corrections.map((c) => [c.original, c.skill])).toEqual([
      ['a ház', 'accusative'],
      ['látok', null]
    ]);
    expect(saved.scores).toEqual(scores);
    // Asked once, with the learner's text as a value of its own and no address anywhere.
    const [messages, options] = vi.mocked(chat).mock.calls[0];
    expect(options).toEqual({ job: 'writing_feedback' });
    expect(JSON.parse(messages[1].content).learnerText).toBe(TEXT);
    expect(JSON.stringify(messages)).not.toContain('@');
    expect(await rows(userId, 'attempt_log')).toMatchObject([{ source: 'writing', result: 'wrong', ref: `writing:${prompt.id}`, answer_text: null }]);
    // A first answer at half weight starts halfway between the middle and wrong.
    expect(await rows(userId, 'user_skill_state')).toMatchObject([{ tag: 'accusative', attempts: 1, correct: 0, score: 0.25 }]);
    expect(await rows(userId, 'ai_usage')).toMatchObject([{ requests: 1, jobs: { writing_feedback: 1 } }]);
    expect((await exportUserData({ id: userId, email: 'nobody@example.com' })).writing).toMatchObject([{ text: TEXT }]);

    await send(userId); // 0.25 moves by a tenth of the way to 0, not two tenths
    const [skill] = await rows(userId, 'user_skill_state');
    expect(skill.score).toBeCloseTo(0.225, 5);
  });

  it('asks once more when the reply is not the JSON asked for', async () => {
    vi.mocked(chat).mockResolvedValueOnce(answer('Here are my thoughts.'));
    const userId = await newUser();
    const saved = await send(userId);
    expect(chat).toHaveBeenCalledTimes(2);
    expect(saved.feedback!.ai).toBe('ok');
    // Each call, the retry too, is one request of the day.
    expect(await rows(userId, 'ai_usage')).toMatchObject([{ requests: 2 }]);
  });

  it('gives up after the second unreadable reply and keeps the text', async () => {
    vi.mocked(chat).mockResolvedValue(answer('{"corrections": []}')); // no praise, no scores
    const userId = await newUser();
    const saved = await send(userId);
    expect(chat).toHaveBeenCalledTimes(2);
    expect(saved).toMatchObject({ text: TEXT, scores: null, feedback: { marking: null, ai: 'failed' } });
    expect(await rows(userId, 'attempt_log')).toEqual([]);
  });

  it('gives 0 for every criterion when the task was not done at all', async () => {
    const zero = { ...scores, communicativeEffectiveness: { score: 0, why: 'off the subject' } };
    vi.mocked(chat).mockResolvedValue(answer(JSON.stringify({ ...good, scores: zero })));
    const saved = await send(await newUser());
    expect(Object.values(saved.scores!).map((s) => s.score)).toEqual([0, 0, 0, 0, 0]);
  });

  it('saves and checks the spelling with the AI off, and calls no model', async () => {
    vi.mocked(aiAvailable).mockResolvedValue(false);
    const userId = await newUser();
    const saved = await send(userId);
    expect(saved).toMatchObject({ scores: null, feedback: { marking: null, ai: 'off', spelling: ['szep'] } });
    expect(chat).not.toHaveBeenCalled();
    expect(await rows(userId, 'ai_usage')).toEqual([]);
  });

  it('refuses a prompt over the byte limit before any call or claim', async () => {
    const userId = await newUser();
    const wide = { ...prompt, points: [{ en: 'x', hu: '€'.repeat(4000) }] };
    const saved = await getSubmission(userId, await submitWriting(userId, wide, '€'.repeat(1500), { eventId: randomUUID() }, true));
    expect(saved!.feedback!.ai).toBe('failed');
    expect(chat).not.toHaveBeenCalled();
    expect(await rows(userId, 'ai_usage')).toEqual([]);
  });

  it('sends nothing to the AI from a page that said it was off', async () => {
    const userId = await newUser();
    const saved = await getSubmission(userId, await submitWriting(userId, prompt, TEXT, { eventId: randomUUID() }, false));
    expect(saved!.feedback!.ai).toBe('off');
    expect(chat).not.toHaveBeenCalled();
  });

  it('takes a reply the database would refuse for unreadable', async () => {
    for (const praise of ['a\0b', 'a\ud800b']) {
      vi.mocked(chat).mockResolvedValue(answer(JSON.stringify({ ...good, praise })));
      expect((await send(await newUser())).feedback).toMatchObject({ ai: 'failed', marking: null });
    }
  });

  it('shows and counts only corrections that can be marked', async () => {
    const corrections = [good.corrections[0], { ...good.corrections[0], original: 'ház', skill: 'plural' }];
    vi.mocked(chat).mockResolvedValue(answer(JSON.stringify({ ...good, corrections })));
    const userId = await newUser();
    expect((await send(userId)).feedback!.marking!.corrections).toHaveLength(1);
    expect(await rows(userId, 'user_skill_state')).toMatchObject([{ tag: 'accusative' }]);
  });

  it('counts both calls of a retry, and stops at the last request of the day', async () => {
    vi.mocked(chat).mockResolvedValue(answer('nonsense'));
    const userId = await newUser();
    const day = new Date().toISOString().slice(0, 10);
    await getDb().execute(sql`INSERT INTO ai_usage (user_id, day, requests) VALUES (${userId}, ${day}, 99)`);
    expect((await send(userId)).feedback!.ai).toBe('limit');
    expect(chat).toHaveBeenCalledTimes(1);
    expect(await rows(userId, 'ai_usage')).toMatchObject([{ requests: 100 }]);
  });

  it('keeps the text when the money runs out or the language service is down', async () => {
    vi.mocked(chat).mockRejectedValue(new AiUnavailableError('budget'));
    vi.mocked(spell).mockRejectedValue(new Error('down'));
    const saved = await send(await newUser());
    expect(saved).toMatchObject({ text: TEXT, feedback: { ai: 'off', spelling: null } });
  });

  it('pays for and stores one piece once, however often it is sent', async () => {
    const userId = await newUser();
    const id = randomUUID();
    await send(userId, id);
    await send(userId, id);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(await submissionsToday(userId)).toBe(1);
    // Another account sending the same id gets nothing of the first one's.
    const other = await newUser();
    await submitWriting(other, prompt, 'Mást írok.', { eventId: id }, true);
    expect(await getSubmission(other, id)).toBeNull();
  });

  it('takes five pieces a day, also when they arrive together', async () => {
    const userId = await newUser();
    const results = await Promise.allSettled(Array.from({ length: DAILY_SUBMISSIONS + 2 }, () => send(userId)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(DAILY_SUBMISSIONS);
    for (const r of results) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(SubmissionLimitError);
    expect(chat).toHaveBeenCalledTimes(DAILY_SUBMISSIONS);
  });
});
