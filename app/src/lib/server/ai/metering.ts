import { getDb } from '$lib/server/db';
import { aiUsage } from '$lib/server/db/schema';
import { and, eq, sql } from 'drizzle-orm';
import type { Job } from './routes';

const DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT ?? 100);
// Whole-site ceiling per day, so a public launch cannot run up an unbounded API bill.
const GLOBAL_DAILY_LIMIT = Number(process.env.AI_GLOBAL_DAILY_LIMIT ?? 2000);

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Throws QuotaError when the user's free daily allowance is exhausted. */
export class QuotaError extends Error {}

export async function checkQuota(userId: string): Promise<{ used: number; limit: number }> {
  const db = getDb();
  const row = (
    await db.select().from(aiUsage).where(and(eq(aiUsage.userId, userId), eq(aiUsage.day, today())))
  )[0];
  const used = row?.requests ?? 0;
  const [{ total }] = await db
    .select({ total: sql<number>`coalesce(sum(${aiUsage.requests}), 0)` })
    .from(aiUsage)
    .where(eq(aiUsage.day, today()));
  if (Number(total) >= GLOBAL_DAILY_LIMIT) throw new QuotaError('the tutor has reached its daily limit for everyone; try again tomorrow');
  if (used >= DAILY_LIMIT) throw new QuotaError(`daily AI limit reached (${DAILY_LIMIT})`);
  return { used, limit: DAILY_LIMIT };
}

export async function recordUsage(userId: string, job: Job, inputTokens: number, outputTokens: number) {
  const db = getDb();
  await db
    .insert(aiUsage)
    .values({ userId, day: today(), requests: 1, inputTokens, outputTokens, jobs: { [job]: 1 } })
    .onConflictDoUpdate({
      target: [aiUsage.userId, aiUsage.day],
      set: {
        requests: sql`${aiUsage.requests} + 1`,
        inputTokens: sql`${aiUsage.inputTokens} + ${inputTokens}`,
        outputTokens: sql`${aiUsage.outputTokens} + ${outputTokens}`,
        jobs: sql`jsonb_set(${aiUsage.jobs}, ARRAY[${job}::text], to_jsonb(coalesce((${aiUsage.jobs}->>${job}::text)::int, 0) + 1))`
      }
    });
}

/** Answered requests per job in a month ('2026-12'). */
export async function callsByJob(month: string): Promise<Record<string, number>> {
  const { rows } = await getDb().execute(sql`
    SELECT j.key AS job, sum(j.value::int) AS calls FROM ai_usage, jsonb_each_text(ai_usage.jobs) j
    WHERE ai_usage.day LIKE ${month + '-%'} GROUP BY j.key`);
  return Object.fromEntries(rows.map((r) => [r.job as string, Number(r.calls)]));
}
