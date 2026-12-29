import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { getDb } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { load } from '../../../routes/admin/stats/+page.server';
import { addDays } from './test-days';
import { ownerStats } from './stats';

vi.mock('#lib/server/feedback/admin.ts', () => ({ isAdminEmail: (email: string) => email === 'admin@example.com' }));

describe.skipIf(!process.env.DATABASE_URL)('owner statistics', () => {
  useOwnDatabase('stats');

  const NOW = Date.parse('2026-03-20T12:00:00Z'); // a Friday; its week began on the 16th
  const account = async (signedUp: string, seconds: Record<string, number> = {}, more = {}) => {
    const [user] = await getDb()
      .insert(users)
      .values({ email: `stats-${randomUUID()}@example.com`, displayName: 'Secret Name', createdAt: new Date(`${signedUp}T23:30:00Z`) })
      .returning();
    await addDays(user.id, seconds, more);
    return user;
  };

  it('counts sign-ups, returns, the median active day and what was completed', async () => {
    // The week of 2 February: all windows are over.
    await account('2026-02-02', { '2026-02-02': 60, '2026-02-09': 180, '2026-03-04': 300 }); // back both times
    await account('2026-02-03', { '2026-02-16': 600 }, { lessons: 1 }); // day 13: the last of the first window
    await account('2026-02-04', { '2026-02-10': 600, '2026-02-18': 600 }); // day 6 and day 14: neither
    await account('2026-02-05', { '2026-03-13': 60, '2026-03-14': 60 }); // days 36 and 37: the last in, the first out
    // The week of 9 March: nobody's 7 days' window is over.
    await account('2026-03-10', { '2026-03-17': 120 }, { stories: 1, drills: 2 });

    const weeks = await ownerStats(NOW);
    expect(weeks).toHaveLength(12);
    const of = (week: string) => weeks.find((w) => w.week === week)!;
    expect(of('2026-02-02')).toMatchObject({ signups: 4, back: [2, 2], medianMinutes: 1 });
    expect(of('2026-02-09')).toMatchObject({ signups: 0, back: [null, null], medianMinutes: 6.5 }); // 3 and 10 minutes
    expect(of('2026-02-16')).toMatchObject({ lessons: 1 });
    expect(of('2026-03-09')).toMatchObject({ signups: 1, back: [null, null] });
    expect(of('2026-03-16')).toMatchObject({ stories: 1, drills: 2, lessons: 0 });
  });

  it('gives the page no name and no address, and refuses a learner', async () => {
    const learner = await account('2026-03-10', { '2026-03-10': 60 });
    const call = (user: unknown) => load({ locals: { user } } as never) as Promise<unknown>;
    const data = JSON.stringify(await call({ email: 'admin@example.com' }));
    expect(data).not.toContain('@');
    expect(data).not.toContain('Secret Name');
    expect(data).not.toContain(learner.id);
    await expect(call(learner)).rejects.toMatchObject({ status: 403 });
    await expect(call(undefined)).rejects.toMatchObject({ status: 403 });
  });
});
