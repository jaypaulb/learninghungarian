import { eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { getDb } from '#lib/server/db/index.ts';
import {
  aiUsage,
  attemptLog,
  classes,
  classMembers,
  classAssignments,
  contentReviews,
  conversationSessions,
  examAttempts,
  exerciseProgress,
  feedback,
  lessonProgress,
  passkeys,
  passwordResets,
  recoveryCodes,
  reviewLog,
  sessions,
  speechDays,
  userDaily,
  userLemmaState,
  userSettings,
  userSkillState,
  userSrsState,
  userStoryProgress,
  webauthnChallenges,
  writingSubmissions,
  type User
} from './schema';

type UserTable = PgTable & { userId: PgColumn };
type EmailTable = PgTable & { email: PgColumn };

export type UserDataEntry =
  /** In the account export, as `section`. Deleted with the account. */
  | { table: UserTable; section: string; export: string[]; redact?: (row: Record<string, unknown>) => Record<string, unknown> }
  /** The same, for a table without a user reference: its rows belong to whoever has the address in `byEmail`. */
  | { table: PgTable; byEmail: PgColumn; section: string; export: string[] }
  /** Not in the export, for this reason. Deleted with the account. */
  | { table: PgTable; byEmail?: PgColumn; exclude: string }
  /**
   * Survives account deletion, with the user reference set to null, for this reason. With `section`,
   * it is also in the account export: the rows whose `by` column is the user.
   */
  | {
      table: PgTable;
      keep: string;
      by?: PgColumn;
      section?: string;
      export?: string[];
      /** Columns emptied when the account goes: what the user typed about anything. */
      erase?: string[];
    };

// These two let the compiler check the column names.
type ColumnNames<T extends PgTable> = (keyof T['_']['columns'] & string)[];
const exported = <T extends UserTable>(section: string, table: T, columns: ColumnNames<T>): UserDataEntry => ({
  table,
  section,
  export: columns
});
const exportedByEmail = <T extends EmailTable>(section: string, table: T, columns: ColumnNames<T>): UserDataEntry => ({
  table,
  byEmail: table.email,
  section,
  export: columns
});

/**
 * Every table that refers to a user or holds an email address. user-data.integration.test.ts fails if
 * one is missing or its delete rule does not match. Rows matched `byEmail` have no foreign key to
 * delete them, so deleteUserById does it from this list. A column added to an exported table is only
 * exported once it is listed here. Never list a password hash, a session token or any other sign-in
 * secret.
 */
export const USER_DATA: UserDataEntry[] = [
  exported('classes', classes, ['id', 'name']),
  exported('classMemberships', classMembers, ['classId', 'nickname']),
  exported('classAssignments', classAssignments, ['classId', 'lessonId', 'storyId', 'due']),
  exported('lessonProgress', lessonProgress, ['userId', 'lessonId', 'status', 'firstAccuracy', 'lastVisitedAt']),
  exported('exerciseProgress', exerciseProgress, [
    'userId',
    'exerciseId',
    'firstResult',
    'bestResult',
    'attempts',
    'lastAttemptAt'
  ]),
  exported('srs', userSrsState, [
    'userId',
    'srsItemId',
    'skill',
    'modality',
    'direction',
    'ease',
    'intervalDays',
    'dueAt',
    'reps',
    'lapses',
    'stability',
    'difficulty',
    'fsrsState',
    'lastReviewAt',
    'scheduler',
    'suspendedAt'
  ]),
  exported('reviewLog', reviewLog, [
    'srsItemId',
    'skill',
    'modality',
    'direction',
    'rating',
    'eventId',
    'reviewedAt',
    'elapsedDays',
    'beforeCard',
    'scheduledDays'
  ]),
  exported('words', userLemmaState, ['entryId', 'senseKey', 'exposures', 'reveals', 'lastRevealId', 'markedKnownAt', 'updatedAt']),
  exported('stories', userStoryProgress, ['storyId', 'status', 'lastPosition', 'finishedAt', 'lastReadingId']),
  exported('skills', userSkillState, ['userId', 'tag', 'attempts', 'correct', 'score', 'updatedAt']),
  exported('feedback', feedback, [
    'id',
    'userId',
    'lessonId',
    'exerciseId',
    'contentVersion',
    'message',
    'consentContact',
    'status',
    'githubIssue',
    'createdAt'
  ]),
  exported('attemptLog', attemptLog, [
    'eventId',
    'exerciseId',
    'source',
    'result',
    'ref',
    'answerText',
    'durationMs',
    'occurredAt',
    'receivedAt'
  ]),
  {
    ...exported('examAttempts', examAttempts, ['id', 'userId', 'examId', 'startedAt', 'finishedAt', 'state', 'answers', 'scores']),
    // The copy of the paper holds the answer key and the recordings' texts: only once the exam is over.
    redact: (row) => (row.finishedAt ? row : { ...row, state: { ...(row.state as object), paper: undefined } })
  } as UserDataEntry,
  exported('writing', writingSubmissions, ['id', 'userId', 'promptId', 'text', 'feedback', 'scores', 'createdAt']),
  exported('conversations', conversationSessions, ['id', 'userId', 'scenarioId', 'transcript', 'feedback', 'startedAt', 'finishedAt']),
  exported('daily', userDaily, ['day', 'minutes', 'activeMs', 'reviews', 'exercises', 'stories', 'lessons', 'drills', 'countedUntil']),
  exported('settings', userSettings, ['data']),
  exported('aiUsage', aiUsage, ['day', 'requests', 'inputTokens', 'outputTokens', 'jobs']),
  exported('speechDays', speechDays, ['day', 'characters']),
  {
    table: contentReviews,
    by: contentReviews.reviewerId,
    section: 'contentReviews',
    export: ['id', 'hu', 'verdict', 'correction', 'note', 'createdAt'] satisfies ColumnNames<typeof contentReviews>,
    erase: ['note'] satisfies ColumnNames<typeof contentReviews>,
    keep: 'a verdict or corrected sentence is about the wording, so it stays, without the reviewer’s identity'
  },
  // No foreign key: a reset can be requested for an address that has no account.
  exportedByEmail('resetRequests', passwordResets, ['createdAt', 'handledAt']),
  { table: sessions, exclude: 'holds sign-in secrets' },
  { table: passkeys, exclude: 'sign-in secret' },
  { table: recoveryCodes, exclude: 'sign-in secret' },
  { table: webauthnChallenges, exclude: 'sign-in secret' }
];

/** The rows of every exported table that belong to this user, by section. */
export async function exportUserData(user: Pick<User, 'id' | 'email'>): Promise<Record<string, unknown[]>> {
  const sections: Record<string, unknown[]> = {};
  for (const entry of USER_DATA) {
    if (!('export' in entry) || !entry.export || !entry.section) continue;
    const columns = Object.fromEntries(entry.export.map((c) => [c, (entry.table as unknown as Record<string, PgColumn>)[c]]));
    const mine =
      'byEmail' in entry && entry.byEmail
        ? eq(entry.byEmail, user.email)
        : eq(('by' in entry && entry.by) || (entry.table as UserTable).userId, user.id);
    const { id } = entry.table as unknown as { id?: PgColumn }; // the logs count up, so this is the order of arrival
    const rows = await getDb()
      .select(columns)
      .from(entry.table)
      .where(mine)
      .orderBy(...(id ? [id] : []));
    sections[entry.section] = 'redact' in entry && entry.redact ? rows.map(entry.redact) : rows;
  }
  return sections;
}
