import { eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { getDb } from '$lib/server/db';
import {
  aiUsage,
  attemptLog,
  exerciseProgress,
  feedback,
  lessonProgress,
  sessions,
  userSettings,
  userSrsState
} from './schema';

type UserTable = PgTable & { userId: PgColumn };

export type UserDataEntry =
  /** In the account export, as `section`. Deleted with the account. */
  | { table: UserTable; section: string; export: string[] }
  /** Not in the export, for this reason. Deleted with the account. */
  | { table: PgTable; exclude: string }
  /** Survives account deletion, with the user reference set to null, for this reason. */
  | { table: PgTable; keep: string };

/** Lets the compiler check the column names. */
const exported = <T extends UserTable>(
  section: string,
  table: T,
  columns: (keyof T['_']['columns'] & string)[]
): UserDataEntry => ({ table, section, export: columns });

/**
 * Every table that refers to a user. user-data.integration.test.ts fails if one is missing or its
 * delete rule does not match. A column added to an exported table is only exported once it is
 * listed here. Never list a password hash, a session token or any other sign-in secret.
 */
export const USER_DATA: UserDataEntry[] = [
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
    'lapses'
  ]),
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
  exported('settings', userSettings, ['data']),
  exported('aiUsage', aiUsage, ['day', 'requests', 'inputTokens', 'outputTokens']),
  { table: sessions, exclude: 'holds sign-in secrets' }
];

/** The rows of every exported table that belong to this user, by section. */
export async function exportUserData(userId: string): Promise<Record<string, unknown[]>> {
  const sections: Record<string, unknown[]> = {};
  for (const entry of USER_DATA) {
    if (!('export' in entry)) continue;
    const { table, section } = entry;
    const columns = Object.fromEntries(entry.export.map((c) => [c, (table as unknown as Record<string, PgColumn>)[c]]));
    sections[section] = await getDb().select(columns).from(table).where(eq(table.userId, userId));
  }
  return sections;
}
