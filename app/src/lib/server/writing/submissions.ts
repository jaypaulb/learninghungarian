import { and, count, desc, eq, gte } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { users, writingSubmissions } from '#lib/server/db/schema.ts';
import { aiAvailable, AiUnavailableError } from '#lib/server/ai/provider.ts';
import { QuotaError } from '#lib/server/ai/metering.ts';
import { review } from '#lib/server/ai/writing.ts';
import { spell } from '#lib/server/nlp/client.ts';
import { logEvent, type EventOptions } from '#lib/server/progress/attempt-log.ts';
import { updateSkills } from '#lib/server/progress/skills.ts';
import { DAILY_SUBMISSIONS, type WritingFeedback, type WritingScores } from '#lib/writing.ts';
import type { WritingPrompt } from './prompts';

export class SubmissionLimitError extends Error {}

const UNMARKED: WritingFeedback = { spelling: null, marking: null, ai: 'failed' };

const startOfDay = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);

export async function submissionsToday(userId: string): Promise<number> {
  const [{ n }] = await getDb()
    .select({ n: count() })
    .from(writingSubmissions)
    .where(and(eq(writingSubmissions.userId, userId), gte(writingSubmissions.createdAt, startOfDay())));
  return n;
}

export async function mySubmissions(userId: string) {
  return getDb()
    .select({ id: writingSubmissions.id, promptId: writingSubmissions.promptId, createdAt: writingSubmissions.createdAt })
    .from(writingSubmissions)
    .where(eq(writingSubmissions.userId, userId))
    .orderBy(desc(writingSubmissions.createdAt))
    .limit(50);
}

export async function getSubmission(userId: string, id: string) {
  const [row] = await getDb()
    .select()
    .from(writingSubmissions)
    .where(and(eq(writingSubmissions.id, id), eq(writingSubmissions.userId, userId)));
  return row ?? null;
}

export async function misspelled(text: string): Promise<string[] | null> {
  const words = [...new Set(text.match(/\p{L}+(?:-\p{L}+)*/gu) ?? [])];
  try {
    return words.length ? (await spell(words)).unknown : [];
  } catch (e) {
    console.error('writing: the spelling check failed:', e);
    return null;
  }
}

/**
 * Saves the piece, then checks its spelling and, if the AI is on, marks it. `eventId` (made on the
 * device) is the submission's id, so sending the same one again saves and pays for nothing.
 * `aiShown`: the page said the text would go to an AI. If it did not, the text goes nowhere.
 */
export async function submitWriting(
  userId: string,
  prompt: WritingPrompt,
  text: string,
  event: EventOptions & { eventId: string },
  aiShown: boolean
): Promise<string> {
  const id = event.eventId;
  const fresh = await getDb().transaction(async (tx) => {
    // One at a time per learner, so that parallel requests cannot pass the daily limit.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');
    const [same] = await tx.select({ userId: writingSubmissions.userId }).from(writingSubmissions).where(eq(writingSubmissions.id, id));
    if (same) return false;
    const [{ n }] = await tx
      .select({ n: count() })
      .from(writingSubmissions)
      .where(and(eq(writingSubmissions.userId, userId), gte(writingSubmissions.createdAt, startOfDay())));
    if (n >= DAILY_SUBMISSIONS) throw new SubmissionLimitError();
    // Stored as not marked from the start: if the server dies now, a reload shows that, not a wait without end.
    await tx.insert(writingSubmissions).values({ id, userId, promptId: prompt.id, text, feedback: UNMARKED });
    return true;
  });
  if (!fresh) return id;

  const feedback: WritingFeedback = { spelling: await misspelled(text), marking: null, ai: 'off' };
  let scores: WritingScores | null = null;
  try {
    if (aiShown && (await aiAvailable('writing_feedback'))) {
      const marked = await review(userId, prompt, text);
      feedback.marking = { corrections: marked.corrections, praise: marked.praise };
      scores = marked.scores;
      feedback.ai = 'ok';
    }
  } catch (e) {
    // The learner's piece is saved whatever happens to the marking.
    if (e instanceof QuotaError) feedback.ai = 'limit';
    else if (!(e instanceof AiUnavailableError)) {
      console.error('writing feedback:', e);
      feedback.ai = 'failed';
    }
  }

  await getDb().transaction(async (tx) => {
    await tx.update(writingSubmissions).set({ feedback, scores }).where(eq(writingSubmissions.id, id));
    if (!feedback.marking) return;
    const { corrections } = feedback.marking;
    const stored = await logEvent(tx, userId, {
      ...event,
      source: 'writing',
      result: corrections.length ? 'wrong' : 'correct',
      ref: `writing:${prompt.id}`
    });
    const tags = [...new Set(corrections.flatMap((c) => c.skill ?? []))];
    if (stored) await updateSkills(tx, userId, tags, 'wrong', stored.occurredAt, 0.5);
  });
  return id;
}
