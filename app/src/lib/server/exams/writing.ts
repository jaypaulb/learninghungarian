/**
 * Marks the texts of a finished mock exam with the `exam_scoring` job, and says where each writing
 * section stands. The marker itself is the writing lab's (`server/ai/writing.ts`).
 */
import { randomUUID } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { examAttempts } from '#lib/server/db/schema.ts';
import { aiAvailable, AiUnavailableError } from '#lib/server/ai/provider.ts';
import { QuotaError } from '#lib/server/ai/metering.ts';
import { review } from '#lib/server/ai/writing.ts';
import type { WritingPrompt } from '#lib/server/writing/prompts.ts';
import { applyMarks, tasksOf, type Paper, type Scores, type TaskMark, type WritingTask } from '#lib/engine/exam-rules.ts';
import { CRITERIA, type WritingScores } from '#lib/writing.ts';
import { getAttempt, type Attempt } from '.';

/**
 * The most an exam's marking prompt can be, serialised: MAX_TEXT characters of at most 4 bytes each,
 * and a task as long as the content schema allows. Under 30,000 tokens even at one token a byte.
 */
export const MAX_EXAM_PROMPT_BYTES = 30_000;
/** No task marked for this long (two calls of at most two minutes each): the marking died with its server. */
const STALE_MS = 5 * 60_000;

export const promptFor = (paper: Paper, task: WritingTask): WritingPrompt => ({
  id: task.id,
  level: paper.level as WritingPrompt['level'], // the content schema allows a writing section at A2 to B2 only
  kind: 'exam',
  task: task.task,
  prompt: task.prompt,
  points: task.points,
  minWords: task.words[0],
  maxWords: task.words[1],
  model: task.model
});

const allTasks = (paper: Paper) => paper.sections.filter((s) => s.kind === 'writing').flatMap(tasksOf);

export type MarkingState = 'marked' | 'pending' | 'off' | 'untold' | 'limit' | 'failed';

export function markingState(attempt: Attempt, aiOn: boolean): MarkingState {
  const scores = attempt.scores!;
  if (allTasks(attempt.state.paper).every((t) => scores.writing?.[t.id])) return 'marked';
  if (!aiOn) return 'off';
  if (!attempt.state.aiNotice) return 'untold';
  return scores.markingFailed ?? 'pending';
}

// An empty text needs no model to say so.
const nothing: TaskMark = {
  corrections: [],
  praise: '',
  scores: Object.fromEntries(CRITERIA.map((c) => [c.id, { score: 0, why: 'Nothing was written.' }])) as WritingScores
};

/** Changes a finished attempt's scores with its row locked. */
const change = <T>(attemptId: string, work: (scores: Scores, attempt: Attempt) => T) =>
  getDb().transaction(async (tx) => {
    const [attempt] = await tx.select().from(examAttempts).where(eq(examAttempts.id, attemptId)).for('update');
    if (!attempt?.scores) return undefined; // the account was deleted meanwhile
    const value = work(attempt.scores, attempt);
    await tx.update(examAttempts).set({ scores: attempt.scores }).where(eq(examAttempts.id, attemptId));
    return value;
  });

/**
 * Marks what is not marked yet. Each task is stored as soon as it is marked, so a later failure or a
 * second try never pays for it again. After a failure only `retry`, the learner's own button, pays for
 * another go. `busy`: another request is marking this attempt.
 */
export async function markWriting(userId: string, examId: string, attemptId: string, retry = false): Promise<{ busy: boolean }> {
  const attempt = await getAttempt(userId, examId, attemptId); // 404 for another user's attempt
  if (!attempt.finishedAt) error(409, 'This exam is not finished');
  // What the learner was not told would go to an AI never does.
  if (!attempt.state.aiNotice || !(await aiAvailable('exam_scoring'))) return { busy: false };

  const me = randomUUID(); // only the claim's owner refreshes or removes it
  const claim = await change(attemptId, (scores) => {
    if (scores.marking && Date.now() - scores.marking.at < STALE_MS) return 'busy' as const;
    if (scores.markingFailed && !retry) return [];
    const tasks = allTasks(attempt.state.paper).filter((t) => !scores.writing?.[t.id]);
    if (tasks.length) scores.marking = { by: me, at: Date.now() };
    delete scores.markingFailed;
    return tasks;
  });
  if (claim === 'busy') return { busy: true };
  if (!claim?.length) return { busy: false };

  for (const task of claim) {
    const text = (attempt.answers[task.id] as string | undefined) ?? '';
    let mark: TaskMark;
    try {
      if (!text.trim()) mark = nothing;
      else {
        const { corrections, praise, scores } = await review(userId, promptFor(attempt.state.paper, task), text, {
          job: 'exam_scoring',
          maxBytes: MAX_EXAM_PROMPT_BYTES
        });
        mark = { corrections, praise, scores: scores! }; // an exam prompt's reply always has scores
      }
      // Inside the try: a mark that cannot be stored must not leave the text "being marked".
      const mine = await change(attemptId, (scores) => {
        (scores.writing ??= {})[task.id] = mark;
        applyMarks(attempt.state.paper, scores);
        if (scores.marking?.by !== me) return false;
        scores.marking.at = Date.now();
        return true;
      });
      if (!mine) return { busy: false }; // taken over as stale: the other request goes on
    } catch (e) {
      if (!(e instanceof QuotaError) && !(e instanceof AiUnavailableError)) console.error('exam scoring:', e);
      await change(attemptId, (scores) => {
        if (scores.marking?.by !== me) return;
        scores.markingFailed = e instanceof QuotaError ? 'limit' : 'failed';
        delete scores.marking;
      });
      return { busy: false };
    }
  }
  await change(attemptId, (scores) => {
    if (scores.marking?.by === me) delete scores.marking;
  });
  return { busy: false };
}
