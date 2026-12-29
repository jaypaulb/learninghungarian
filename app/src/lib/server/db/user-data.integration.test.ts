import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, getTableName, sql } from 'drizzle-orm';
import type { Cookies } from '@sveltejs/kit';
import { getDb } from './index';
import { feedback, passwordResets, sessions, speechDays, users, type User } from './schema';
import { USER_DATA, type UserDataEntry } from './user-data';
import { deleteUserById, getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { hashPassword } from '#lib/server/auth/password.ts';
import { COOKIE, createSession } from '#lib/server/auth/session.ts';
import { metered } from '#lib/server/ai/metering.ts';
import { recordAttempt } from '#lib/server/progress/record-attempt.ts';
import { setSetting } from '#lib/server/settings.ts';
import { GET } from '../../../routes/account/export/+server';

type UserReference = { table: string; rule: string };

/**
 * What is wrong between the database and the list. `references` are the foreign keys that point at
 * `users`, `emailTables` the other tables with a column for an email address.
 */
function problems(references: UserReference[], emailTables: string[], list: UserDataEntry[]): string[] {
  const entries = new Map(list.map((entry) => [getTableName(entry.table), entry]));
  const found = references.flatMap(({ table, rule }) => {
    const entry = entries.get(table);
    if (!entry) return [`${table} refers to users but is not in USER_DATA (src/lib/server/db/user-data.ts)`];
    const expected = 'keep' in entry ? 'SET NULL' : 'CASCADE';
    return rule === expected ? [] : [`${table}: the delete rule is ${rule}, but its USER_DATA entry needs ${expected}`];
  });
  for (const table of emailTables) {
    const entry = entries.get(table);
    if (!entry) found.push(`${table} holds an email address but is not in USER_DATA (src/lib/server/db/user-data.ts)`);
    else if (!('byEmail' in entry)) found.push(`${table} has no foreign key to users, so its USER_DATA entry needs byEmail`);
  }
  for (const table of entries.keys()) {
    if (!emailTables.includes(table) && !references.some((r) => r.table === table)) {
      found.push(`${table} is in USER_DATA but has no foreign key to users`);
    }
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

  const readEmailTables = async () =>
    (
      await getDb().execute<{ table: string }>(sql`
        SELECT DISTINCT c.table_name AS table
        FROM information_schema.columns c
        JOIN information_schema.tables t USING (table_schema, table_name)
        WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
          AND c.column_name ILIKE '%email%' AND c.table_name <> 'users'`)
    ).rows.map((r) => r.table);
  /** Tables with a foreign key to users are covered by that, also when they hold an address. */
  const readDatabase = async () => {
    const references = await readReferences();
    const emailTables = (await readEmailTables()).filter((table) => !references.some((r) => r.table === table));
    return { references, emailTables };
  };

  it('lists every table that refers to users or holds an email address, with a matching delete rule', async () => {
    const { references, emailTables } = await readDatabase();
    expect(emailTables).toContain('password_resets');
    expect(problems(references, emailTables, USER_DATA)).toEqual([]);
  });

  it('notices a missing table, a wrong delete rule and a stale entry', async () => {
    const { references, emailTables } = await readDatabase();
    const without = (table: unknown) => USER_DATA.filter((entry) => entry.table !== table);

    for (const { table } of USER_DATA) {
      const name = getTableName(table);
      const why = emailTables.includes(name) ? 'holds an email address' : 'refers to users';
      expect(problems(references, emailTables, without(table))).toEqual([expect.stringContaining(`${name} ${why}`)]);
    }
    expect(problems(references, emailTables, [...without(passwordResets), { table: passwordResets, exclude: 'test' }])).toEqual([
      'password_resets has no foreign key to users, so its USER_DATA entry needs byEmail'
    ]);
    const kept = [...without(feedback), { table: feedback, keep: 'test' }];
    expect(problems(references, emailTables, kept)).toEqual(['feedback: the delete rule is CASCADE, but its USER_DATA entry needs SET NULL']);
    const setNull = references.map((r) => (r.table === 'feedback' ? { ...r, rule: 'SET NULL' } : r));
    expect(problems(setNull, emailTables, kept)).toEqual([]);
    expect(problems(setNull, emailTables, USER_DATA)).toEqual(['feedback: the delete rule is SET NULL, but its USER_DATA entry needs CASCADE']);
    expect(problems(references.filter((r) => r.table !== 'feedback'), emailTables, USER_DATA)).toEqual([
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
    await createSession(id, { set: (name: string, value: string) => name === COOKIE && (token = value) } as unknown as Cookies, () => true);
    const [session] = await getDb().select().from(sessions).where(eq(sessions.userId, id));
    await metered(id, 'tutor_chat', async () => ({ text: 'x', inputTokens: 11, outputTokens: 22, provider: 'mock' }));
    await setSetting(id, 'reviewCap', 12);
    await getDb().insert(speechDays).values({ userId: id, day: '2026-12-28', characters: 40 });
    const { id: exerciseId } = (await getDb().execute(sql`SELECT id FROM exercises WHERE lesson_id IS NOT NULL ORDER BY id LIMIT 1`)).rows[0];
    await recordAttempt(id, exerciseId as string, 'correct', { answerText: 'my answer' });

    const other = await getOrCreateUserByEmail(`export-other-${randomUUID()}@example.com`);
    await recordAttempt(other.id, exerciseId as string, 'wrong', { answerText: 'their answer' });

    const handledAt = new Date();
    await getDb().insert(passwordResets).values([{ email: user.email, handledAt }, { email: other.email }]);

    const text = await download(user);
    const body = JSON.parse(text);
    expect(Object.keys(body)).toEqual([
      'exportedAt',
      'user',
      ...USER_DATA.flatMap((entry) => ('export' in entry ? [entry.section] : []))
    ]);
    expect(body.aiUsage).toEqual([expect.objectContaining({ requests: 1, inputTokens: 11, outputTokens: 22 })]);
    expect(body.speechDays).toEqual([{ day: '2026-12-28', characters: 40 }]);
    expect(body.resetRequests).toEqual([{ createdAt: expect.any(String), handledAt: handledAt.toISOString() }]);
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

describe.skipIf(!process.env.DATABASE_URL)('account deletion', () => {
  const requests = (email: string) => getDb().select().from(passwordResets).where(eq(passwordResets.email, email));

  it('removes the reset requests of that address, handled or not, and no others', async () => {
    const [user, other] = [
      await getOrCreateUserByEmail(`delete-${randomUUID()}@example.com`),
      await getOrCreateUserByEmail(`delete-other-${randomUUID()}@example.com`)
    ];
    const noAccount = `delete-none-${randomUUID()}@example.com`;
    await getDb()
      .insert(passwordResets)
      .values([{ email: user.email }, { email: user.email, handledAt: new Date() }, { email: other.email }, { email: noAccount }]);

    await getDb().insert(speechDays).values({ userId: user.id, day: '2026-12-28', characters: 40 });
    await deleteUserById(user.id);
    expect(await requests(user.email)).toEqual([]);
    expect(await getDb().select().from(speechDays).where(eq(speechDays.userId, user.id))).toEqual([]);
    expect(await requests(other.email)).toHaveLength(1);
    expect(await requests(noAccount)).toHaveLength(1);
  });

  it('is all or nothing: if the reset requests cannot be deleted, the account stays', async () => {
    const user = await getOrCreateUserByEmail(`delete-fail-${randomUUID()}@example.com`);
    const broken: UserDataEntry = { table: passwordResets, byEmail: sql`no_such_column` as never, exclude: 'test' };
    USER_DATA.push(broken);
    try {
      await expect(deleteUserById(user.id)).rejects.toThrow('no_such_column');
    } finally {
      USER_DATA.pop();
    }
    expect((await getOrCreateUserByEmail(user.email)).id).toBe(user.id);
  });
});
