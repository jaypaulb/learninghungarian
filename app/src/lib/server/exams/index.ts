/**
 * Mock exam attempts. The server owns the clock and the play counts: every change locks the
 * attempt's row, first closes a section whose time has run out, then does its own work.
 */
import { error } from '@sveltejs/kit';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { examAttempts, examSections, exams, users } from '$lib/server/db/schema';
import { logEvent, type Tx } from '$lib/server/progress/attempt-log';
import {
  cleanAnswer,
  isAvailable,
  itemsOf,
  scoreItem,
  scorePaper,
  type AttemptState,
  type Paper,
  type Section
} from '$lib/engine/exam-rules';

/** How late a request may arrive after zero and still count: the page sends its answers at zero. */
export const GRACE_MS = 3000;

export type Attempt = typeof examAttempts.$inferSelect;

export const listExams = () =>
  getDb()
    .select({ id: exams.id, exam: exams.exam, level: exams.level, title: exams.title, description: exams.description, status: exams.status })
    .from(exams)
    .orderBy(asc(exams.exam), asc(exams.level), asc(exams.id));

export async function getPaper(examId: string): Promise<(Paper & { description: string | null }) | null> {
  // One snapshot: an import between the two reads must not pair old rules with new questions.
  return getDb().transaction(
    async (tx) => {
      const [exam] = await tx.select().from(exams).where(eq(exams.id, examId));
      if (!exam) return null;
      const sections = await tx.select().from(examSections).where(eq(examSections.examId, examId)).orderBy(asc(examSections.position));
      return {
        id: exam.id,
        exam: exam.exam,
        level: exam.level,
        title: exam.title,
        description: exam.description,
        status: exam.status,
        passRules: exam.passRules,
        sections: sections.map(({ id, kind, title, minutes, points, payload }) => ({ id, kind, title, minutes, points, payload }))
      };
    },
    { isolationLevel: 'repeatable read' }
  );
}

export async function requirePaper(examId: string) {
  const paper = await getPaper(examId);
  if (!paper) error(404, 'Exam not found');
  return paper;
}

const mine = (userId: string, examId: string) => and(eq(examAttempts.userId, userId), eq(examAttempts.examId, examId));

export const attemptsFor = (userId: string, examId: string) =>
  getDb().select().from(examAttempts).where(mine(userId, examId)).orderBy(desc(examAttempts.startedAt));

export async function openAttemptId(userId: string, examId: string): Promise<string | undefined> {
  const [row] = await getDb()
    .select({ id: examAttempts.id })
    .from(examAttempts)
    .where(and(mine(userId, examId), isNull(examAttempts.finishedAt)));
  return row?.id;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function getAttempt(userId: string, examId: string, attemptId: string): Promise<Attempt> {
  const [row] = UUID.test(attemptId)
    ? await getDb().select().from(examAttempts).where(and(mine(userId, examId), eq(examAttempts.id, attemptId)))
    : [];
  if (!row) error(404, 'Attempt not found');
  return row;
}

/** The section being sat, or the next one to start. Undefined once every section that can be sat is done. */
export const currentSection = (state: AttemptState): Section | undefined =>
  state.paper.sections.find((s) => isAvailable(s) && !state.sections[s.id]?.finishedAt);

export const deadline = (state: AttemptState, section: Section) => {
  const started = state.sections[section.id]?.startedAt;
  return started ? Date.parse(started) + section.minutes * 60_000 : undefined;
};

/** One answer event per answered item, written once: when its section closes. */
async function closeSection(tx: Tx, attempt: Attempt, section: Section, at: number) {
  attempt.state.sections[section.id].finishedAt = new Date(at).toISOString();
  for (const item of itemsOf(section)) {
    const value = attempt.answers[item.id];
    if (value === undefined) continue;
    const { result, given } = scoreItem(item, value);
    await logEvent(tx, attempt.userId, {
      source: 'exam',
      exerciseId: null,
      ref: `exam:${attempt.examId}:${item.id}`,
      result,
      answerText: given,
      occurredAt: new Date(at)
    });
  }
}

export async function changeAttempt<T>(
  userId: string,
  examId: string,
  attemptId: string,
  work: (attempt: Attempt, section: Section | undefined, close: () => Promise<void>) => Promise<T> | T
): Promise<{ attempt: Attempt; value: T }> {
  await getAttempt(userId, examId, attemptId); // 404 for a bad id or another user's attempt
  return getDb().transaction(async (tx) => {
    const [attempt] = await tx.select().from(examAttempts).where(eq(examAttempts.id, attemptId)).for('update');
    const { state } = attempt;
    let section = attempt.finishedAt ? undefined : currentSection(state);
    const end = section && deadline(state, section);
    if (section && end !== undefined && Date.now() > end + GRACE_MS) {
      await closeSection(tx, attempt, section, end);
      section = currentSection(state);
    }
    const value = await work(attempt, section, async () => {
      const due = deadline(state, section!);
      await closeSection(tx, attempt, section!, Math.min(Date.now(), due!));
    });
    if (!attempt.finishedAt && !currentSection(state)) {
      attempt.finishedAt = new Date();
      attempt.scores = scorePaper(state.paper, attempt.answers);
    }
    const { answers, scores, finishedAt } = attempt;
    await tx.update(examAttempts).set({ state, answers, scores, finishedAt }).where(eq(examAttempts.id, attemptId));
    return { attempt, value };
  });
}

/** Starts the clock of the current section, if it is not running. */
export function startSection(state: AttemptState, section: Section) {
  state.sections[section.id] ??= { startedAt: new Date().toISOString() };
}

/** A new attempt with its first section running, or the one already open. */
export async function startAttempt(userId: string, paper: Paper): Promise<string> {
  const first = paper.sections.find(isAvailable);
  if (!first) error(409, 'No part of this exam is available yet');
  return getDb().transaction(async (tx) => {
    // Two clicks at once must not make two attempts.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');
    const [open] = await tx
      .select({ id: examAttempts.id })
      .from(examAttempts)
      .where(and(mine(userId, paper.id), isNull(examAttempts.finishedAt)));
    if (open) return open.id;
    const state: AttemptState = { paper, sections: {}, plays: {} };
    startSection(state, first);
    const [row] = await tx.insert(examAttempts).values({ userId, examId: paper.id, state }).returning({ id: examAttempts.id });
    return row.id;
  });
}

/** Throws unless `sectionId` is the section being sat now. */
export function requireRunning(state: AttemptState, section: Section | undefined, sectionId: unknown): asserts section is Section {
  if (!section || section.id !== sectionId || !state.sections[section.id]) error(409, 'This section is closed');
}

/** Stores answers by item id. An empty one removes what was there; one that is not an answer is refused. */
export function saveAnswers(attempt: Attempt, section: Section, given: unknown) {
  if (typeof given !== 'object' || given === null || Array.isArray(given)) error(400, 'answers must be an object');
  const items = new Map(itemsOf(section).map((i) => [i.id, i]));
  for (const [id, raw] of Object.entries(given)) {
    const item = items.get(id);
    const value = item ? cleanAnswer(item, raw) : null;
    if (value === null) error(400, `not an answer to ${id.slice(0, 50)}`);
    if (value === undefined) delete attempt.answers[id];
    else attempt.answers[id] = value;
  }
}
