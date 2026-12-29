import { describe, it, expect, beforeAll, vi } from 'vitest';
import { callsByJob, metered, QuotaError } from './metering';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { sql } from 'drizzle-orm';

describe.skipIf(!process.env.DATABASE_URL)('ai metering', () => {
  let userId: string;
  beforeAll(async () => {
    userId = (await getOrCreateUserByEmail(`ai-${Date.now()}@example.com`)).id;
  });

  const reply = (inputTokens: number, outputTokens: number) => async () => ({ text: 'x', inputTokens, outputTokens, provider: 'mock' });
  const usage = async (id: string) =>
    (await getDb().execute(sql`SELECT requests, input_tokens, output_tokens, jobs FROM ai_usage WHERE user_id=${id}`)).rows[0];

  it('accumulates usage per day, and does not count a failed call', async () => {
    await metered(userId, 'tutor_chat', reply(100, 50));
    await metered(userId, 'tutor_chat', reply(10, 5));
    await expect(metered(userId, 'tutor_chat', () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    const row = await usage(userId);
    expect(Number(row.requests)).toBe(2);
    expect(Number(row.input_tokens)).toBe(110);
    expect(Number(row.output_tokens)).toBe(55);
    expect(row.jobs).toEqual({ tutor_chat: 2 });
    expect((await callsByJob(new Date().toISOString().slice(0, 7))).tutor_chat).toBeGreaterThanOrEqual(2);
  });

  it('gives the last request of the day to one of many sent at once, whatever the job', async () => {
    const capped = (await getOrCreateUserByEmail(`ai-cap-${Date.now()}@example.com`)).id;
    await getDb().execute(
      sql`INSERT INTO ai_usage (user_id, day, requests) VALUES (${capped}, to_char(now() AT TIME ZONE 'utc','YYYY-MM-DD'), 99)`
    );
    const call = vi.fn(reply(1, 1));
    const all = await Promise.allSettled(
      (['tutor_chat', 'explain_mistake', 'tutor_chat', 'explain_mistake', 'tutor_chat'] as const).map((job) => metered(capped, job, call))
    );
    expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(all.flatMap((r) => (r.status === 'rejected' ? [r.reason.constructor] : []))).toEqual(Array(4).fill(QuotaError));
    expect(call).toHaveBeenCalledOnce();
    expect(Number((await usage(capped)).requests)).toBe(100);
  });
});
