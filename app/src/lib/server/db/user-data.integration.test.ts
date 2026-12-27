import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, getTableName, sql } from 'drizzle-orm';
import type { Cookies } from '@sveltejs/kit';
import { getDb } from './index';
import { feedback, sessions, users, type User } from './schema';
import { USER_DATA, type UserDataEntry } from './user-data';
import { getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { hashPassword } from '$lib/server/auth/password';
import { createSession } from '$lib/server/auth/session';
import { recordUsage } from '$lib/server/ai/metering';
import { recordAttempt } from '$lib/server/progress/record-attempt';
import { setSetting } from '$lib/server/settings';
import { GET } from '../../../routes/account/export/+server';

type UserReference = { table: string; rule: string };

/** What is wrong between the foreign keys that point at `users` and the list. */
function problems(references: UserReference[], list: UserDataEntry[]): string[] {
  const entries = new Map(list.map((entry) => [getTableName(entry.table), entry]));
  const found = references.flatMap(({ table, rule }) => {
    const entry = entries.get(table);
    if (!entry) return [`${table} refers to users but is not in USER_DATA (src/lib/server/db/user-data.ts)`];
    const expected = 'keep' in entry ? 'SET NULL' : 'CASCADE';
    return rule === expected ? [] : [`${table}: the delete rule is ${rule}, but its USER_DATA entry needs ${expected}`];
  });
  for (const table of entries.keys()) {
    if (!references.some((r) => r.table === table)) found.push(`${table} is in USER_DATA but has no foreign key to users`);
  }
  return found;
}

describe.skipIf(!process.env.DATABASE_URL)('user-data registry', () => {
  const readReferences = async () =>
    (
      await getDb().execute<UserReference>(sql`
        SELECT DISTINCT tc.table_name AS table, rc.delete_rule AS rule
        FROM information_schema.table_constraints tc
        JOIN information_schema.referential_constraints rc USING (constraint_schema, constraint_name)
        JOIN information_schema.constraint_column_usage ccu USING (constraint_schema, constraint_name)
        WHERE tc.constraint_type = 'FOREIGN KEY' AND ccu.table_schema = 'public' AND ccu.table_name = 'users'
        ORDER BY 1`)
    ).rows;

  it('lists every table that refers to users, with a matching delete rule', async () => {
    expect(problems(await readReferences(), USER_DATA)).toEqual([]);
  });

  it('notices a missing table, a wrong delete rule and a stale entry', async () => {
    const references = await readReferences();
    const without = (table: unknown) => USER_DATA.filter((entry) => entry.table !== table);

    for (const { table } of USER_DATA) {
      expect(problems(references, without(table))).toEqual([expect.stringContaining(`${getTableName(table)} refers to users`)]);
    }
    const kept = [...without(feedback), { table: feedback, keep: 'test' }];
    expect(problems(references, kept)).toEqual(['feedback: the delete rule is CASCADE, but its USER_DATA entry needs SET NULL']);
    const setNull = references.map((r) => (r.table === 'feedback' ? { ...r, rule: 'SET NULL' } : r));
    expect(problems(setNull, kept)).toEqual([]);
    expect(problems(setNull, USER_DATA)).toEqual(['feedback: the delete rule is SET NULL, but its USER_DATA entry needs CASCADE']);
    expect(problems(references.filter((r) => r.table !== 'feedback'), USER_DATA)).toEqual([
      'feedback is in USER_DATA but has no foreign key to users'
    ]);
  });
});

describe.skipIf(!process.env.DATABASE_URL)('account export', () => {
  const download = async (user: User) => (await GET({ locals: { user } } as never)).text();

  it('has every section, only for this user, and no sign-in secret', async () => {
    const passwordHash = await hashPassword(randomUUID());
    const { id } = await getOrCreateUserByEmail(`export-${randomUUID()}@example.com`);
    const [user] = await getDb().update(users).set({ passwordHash }).where(eq(users.id, id)).returning();
    let token = '';
    await createSession(id, { set: (_name: string, value: string) => (token = value) } as unknown as Cookies);
    const [session] = await getDb().select().from(sessions).where(eq(sessions.userId, id));
    await recordUsage(id, 11, 22);
    await setSetting(id, 'reviewCap', 12);
    const { id: exerciseId } = (await getDb().execute(sql`SELECT id FROM exercises WHERE lesson_id IS NOT NULL LIMIT 1`)).rows[0];
    await recordAttempt(id, exerciseId as string, 'correct', { answerText: 'my answer' });

    const other = await getOrCreateUserByEmail(`export-other-${randomUUID()}@example.com`);
    await recordAttempt(other.id, exerciseId as string, 'wrong', { answerText: 'their answer' });

    const text = await download(user);
    const body = JSON.parse(text);
    expect(Object.keys(body)).toEqual([
      'exportedAt',
      'user',
      ...USER_DATA.flatMap((entry) => ('export' in entry ? [entry.section] : []))
    ]);
    expect(body.aiUsage).toEqual([expect.objectContaining({ requests: 1, inputTokens: 11, outputTokens: 22 })]);
    expect(body.settings).toEqual([{ data: { reviewCap: 12 } }]);
    expect(body.exerciseProgress).toEqual([expect.objectContaining({ userId: id, exerciseId, attempts: 1 })]);
    expect(body.attemptLog).toEqual([
      expect.objectContaining({ exerciseId, source: 'lesson', result: 'correct', answerText: 'my answer' })
    ]);

    expect(token).not.toBe('');
    for (const secret of [passwordHash, token, session.id]) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/password|session|token"/i);
  });
});
