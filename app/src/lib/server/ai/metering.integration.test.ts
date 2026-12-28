import { describe, it, expect, beforeAll } from 'vitest';
import { callsByJob, checkQuota, recordUsage, QuotaError } from './metering';
import { getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { getDb } from '$lib/server/db';
import { sql } from 'drizzle-orm';

describe.skipIf(!process.env.DATABASE_URL)('ai metering', () => {
  let userId: string;
  beforeAll(async () => {
    userId = (await getOrCreateUserByEmail(`ai-${Date.now()}@example.com`)).id;
  });

  it('accumulates usage per day', async () => {
    await recordUsage(userId, 'tutor_chat', 100, 50);
    await recordUsage(userId, 'tutor_chat', 10, 5);
    const row = (
      await getDb().execute(sql`SELECT requests, input_tokens, output_tokens, jobs FROM ai_usage WHERE user_id=${userId}`)
    ).rows[0];
    expect(Number(row.requests)).toBe(2);
    expect(Number(row.input_tokens)).toBe(110);
    expect(Number(row.output_tokens)).toBe(55);
    expect(row.jobs).toEqual({ tutor_chat: 2 });
    expect((await callsByJob(new Date().toISOString().slice(0, 7))).tutor_chat).toBeGreaterThanOrEqual(2);
  });

  it('enforces the daily cap', async () => {
    const capped = (await getOrCreateUserByEmail(`ai-cap-${Date.now()}@example.com`)).id;
    process.env.AI_DAILY_LIMIT_TEST_BYPASS = ''; // documentation only
    // simulate reaching the limit directly
    await getDb().execute(
      sql`INSERT INTO ai_usage (user_id, day, requests) VALUES (${capped}, to_char(now() AT TIME ZONE 'utc','YYYY-MM-DD'), 100)`
    );
    await expect(checkQuota(capped)).rejects.toThrow(QuotaError);
  });
});
