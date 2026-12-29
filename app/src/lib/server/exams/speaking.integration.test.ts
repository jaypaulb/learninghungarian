import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { aiUsage, examAttempts } from '#lib/server/db/schema.ts';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { GRACE_MS } from '#lib/engine/exam-rules.ts';
import { changeAttempt, getAttempt, requirePaper, startAttempt, startSection } from '.';
import { markWriting } from './writing';
import { MAX_LINES, markSpeaking, nextStage, sayInExam } from './speaking';
import { MAX_LEARNER_CHARS, MAX_REPLY_CHARS } from '#lib/conversation.ts';

/** A stand-in for the model behind an OpenAI-compatible address: it answers with these, in order. */
function model(...replies: string[]) {
  const asked: { role: string; content: string }[][] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    asked.push(JSON.parse(String(init!.body)).messages);
    return Response.json({ choices: [{ message: { content: replies.shift() ?? 'EXAMINER: Rendben.' }, finish_reason: 'stop' }] });
  });
  return asked;
}
const route = '{"provider":"openai-compat","model":"fake","baseUrl":"http://model.invalid"}';
const score = (n: number) => ({ score: n, why: 'why' });
const marking = JSON.stringify({ formalAccuracy: score(4), vocabulary: score(3), style: score(3), communicativeEffectiveness: score(5) });

// Needs the imported sample paper, which dev-setup.sh provides.
describe.skipIf(!process.env.DATABASE_URL)('speaking in an exam', () => {
  const EXAM = 'sample-speaking';
  let userId: string;
  let id: string;
  beforeEach(async () => {
    userId = (await getOrCreateUserByEmail(`oral-${randomUUID()}@example.com`)).id;
    id = await startAttempt(userId, await requirePaper(EXAM));
    vi.stubEnv('AI_ROUTES', `{"conversation_turn":${route},"exam_scoring":${route}}`);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const say = async (n: number, text: string, spoken = false) =>
    sayInExam(userId, EXAM, id, { sectionId: 'speaking', stage: (await talk())?.stage ?? 0, n, text, spoken });
  const next = (from: number) => nextStage(userId, EXAM, id, { sectionId: 'speaking', from });
  const finish = () => changeAttempt(userId, EXAM, id, (_a, s, close) => void (s && close()));
  const talk = async () => (await getAttempt(userId, EXAM, id)).state.speaking?.speaking;

  it('runs the three stages in order with both roles, and scales the marks', async () => {
    const asked = model('EXAMINER: Köszönöm.', 'PARTNER: Én is. És te?', 'PARTNER: Nem tudom, inkább sétáljunk.', 'PARTNER: Nem én.', marking);
    expect((await say(0, 'Jól vagyok.')).reply).toMatchObject({ role: 'examiner', text: 'Köszönöm.', stage: 0 });
    await next(0);
    expect((await say(1, 'Szeretek főzni.')).reply).toMatchObject({ role: 'partner', stage: 1 });
    expect((await say(1, 'Szeretek főzni.')).reply).toMatchObject({ role: 'partner' }); // sent again: from the store
    await say(2, 'Menjünk a moziba!');
    await next(1);
    await next(1); // a second click moves nothing
    // The individual talk is the learner's: only the examiner answers, whoever the model names.
    expect((await say(3, 'A képen emberek vannak.')).reply).toMatchObject({ role: 'examiner', stage: 2 });
    expect((await talk())!.stage).toBe(2);
    expect(asked).toHaveLength(4);
    expect(asked[1][0].content).toMatch(/PARTNER/);
    expect(asked[1][0].content).toContain('Beszélgessenek a hétvégéről!');

    await finish();
    await markSpeaking(userId, EXAM, id);
    await markSpeaking(userId, EXAM, id); // once
    expect(asked).toHaveLength(5);
    const transcript = asked[4].at(-1)!.content;
    expect(transcript).toContain('Menjünk a moziba!');
    expect(transcript).not.toContain('Jól vagyok.'); // the warm-up is not marked
    const attempt = await getAttempt(userId, EXAM, id);
    expect(attempt.scores!.sections).toMatchObject([{ got: 18.75, max: 25, available: true }]);
    const [usage] = await getDb().select().from(aiUsage).where(eq(aiUsage.userId, userId));
    expect(usage.jobs).toEqual({ conversation_turn: 4, exam_scoring: 1 });
  });

  it('does not mark what was only heard, and tells the marker which lines were', async () => {
    const asked = model('EXAMINER: Igen.', 'EXAMINER: Igen.');
    await next(0);
    await say(0, 'Szeretek fozni.', true);
    await finish(); // ends the section from whatever stage it is in
    await markSpeaking(userId, EXAM, id);
    expect(asked).toHaveLength(1); // no marking call: nothing was typed or corrected
    expect((await getAttempt(userId, EXAM, id)).scores!.sections).toMatchObject([{ available: false, notScored: true }]);
  });

  it('gives the marker nothing the learner did not check, and the pictures', async () => {
    const asked = model('EXAMINER: Igen.', 'EXAMINER: Igen.', marking);
    await next(0);
    await say(0, 'Szeretek fozni.', true);
    await say(1, 'Szeretek olvasni.');
    await finish();
    await markSpeaking(userId, EXAM, id);
    const transcript = asked.at(-1)!.at(-1)!.content;
    expect(transcript).not.toContain('fozni');
    expect(transcript).toContain('spoken answer, not shown');
    expect(transcript).toContain('Szeretek olvasni.');
    expect(transcript).toContain('The four pictures show:');
  });

  it('refuses a line once its stage or the section is over, and one that cannot be answered', async () => {
    model();
    const [row] = await getDb().select().from(examAttempts).where(eq(examAttempts.id, id));
    row.state.sections.speaking.startedAt = new Date(Date.now() - 3 * 60_000 - GRACE_MS - 1000).toISOString();
    await getDb().update(examAttempts).set({ state: row.state }).where(eq(examAttempts.id, id));
    await expect(say(0, 'Szia!')).rejects.toMatchObject({ status: 409 });
    await next(0);
    await expect(say(5, 'Szia!')).rejects.toMatchObject({ status: 409 });
    await expect(say(0, 'x'.repeat(301))).rejects.toMatchObject({ status: 413 });

    vi.stubEnv('AI_ROUTES', `{"conversation_turn":"none","exam_scoring":"none"}`);
    await expect(say(0, 'Szia!')).rejects.toMatchObject({ name: 'AiUnavailableError' });
    await finish();
    await markSpeaking(userId, EXAM, id);
    expect((await getAttempt(userId, EXAM, id)).scores).toMatchObject({ verdicts: [], sections: [{ notScored: true }] });
  });

  it('keeps a line the model did not answer, and replaces it when it is sent again', async () => {
    const down = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('down'));
    await expect(say(0, 'Szia!')).rejects.toThrow();
    expect((await talk())!.lines).toMatchObject([{ text: 'Szia!' }]);
    down.mockRestore();
    model();
    await say(0, 'Jó napot!');
    expect((await talk())!.lines.map((l) => l.text)).toEqual(['Jó napot!', 'Rendben.']);
  });

  it('refuses a line written for a stage that has been left', async () => {
    model();
    await next(0);
    await expect(sayInExam(userId, EXAM, id, { sectionId: 'speaking', stage: 0, n: 0, text: 'Szia!', spoken: false })).rejects.toMatchObject({ status: 409 });
  });

  it('keeps an unanswered line from a stage that has been left', async () => {
    await next(0);
    const down = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('down'));
    await expect(say(0, 'Szeretek főzni.')).rejects.toThrow();
    down.mockRestore();
    model();
    expect((await next(1)).lines.map((l) => l.text)).toEqual(['Szeretek főzni.']);
    await say(1, 'A képen emberek vannak.');
    expect((await talk())!.lines.map((l) => l.text)).toEqual(['Szeretek főzni.', 'A képen emberek vannak.', 'Rendben.']);
  });

  it('stops taking lines while the talk can still be marked', async () => {
    const long = `EXAMINER: ${'€'.repeat(MAX_REPLY_CHARS)}`;
    const asked = model(...Array<string>(MAX_LINES).fill(long));
    await next(0);
    await next(1);
    let n = 0;
    const learner = '\u0001'.repeat(MAX_LEARNER_CHARS); // the longest a character gets when it is sent
    await expect(
      (async () => {
        for (; n < MAX_LINES; n++) await say(n, learner);
      })()
    ).rejects.toMatchObject({ status: 409 });
    expect(n).toBeGreaterThan(5);
    expect((await talk())!.lines).toHaveLength(2 * n);
    asked.length = 0;
    model(marking);
    await finish();
    await markSpeaking(userId, EXAM, id);
    expect((await talk())!.marks).toBeDefined();
  });

  it('stores no control characters from the model', async () => {
    model(`EXAMINER: Jó\u0001\u001b napot. \ud800`);
    expect((await say(0, 'Szia!')).reply.text).toMatch(/^Jó +napot\.$/);
  });

  it('keeps the writing marks of a paper that has both, whichever is marked first', async () => {
    const paper = await requirePaper(EXAM);
    const writing = (await requirePaper('fixture-writing')).sections.find((s) => s.kind === 'writing')!;
    for (const order of ['writing', 'speaking']) {
      userId = (await getOrCreateUserByEmail(`both-${randomUUID()}@example.com`)).id;
      id = await startAttempt(userId, { ...paper, sections: [...paper.sections, writing] }, true);
      vi.restoreAllMocks();
      model();
      await next(0);
      await say(0, 'Szeretek olvasni.');
      await finish();
      await changeAttempt(userId, EXAM, id, (a, s, close) => {
        startSection(a.state, s!, true);
        close(); // nothing written: marked without a model call
      });
      model(marking);
      const marks = [() => markWriting(userId, EXAM, id), () => markSpeaking(userId, EXAM, id)];
      for (const mark of order === 'writing' ? marks : marks.reverse()) await mark();
      const scores = (await getAttempt(userId, EXAM, id)).scores!;
      expect(scores.sections.map((s) => s.available)).toEqual([true, true]);
      expect(Object.keys(scores.writing!)).not.toHaveLength(0);
    }
  });
});
