import { getDb } from '#lib/server/db/index.ts';
import { aiUsage } from '#lib/server/db/schema.ts';
import { and, eq, sql } from 'drizzle-orm';
import type { ChatResult } from './provider';
import type { Job } from './routes';

const DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT ?? 100);
// Whole-site ceiling per day, so a public launch cannot run up an unbounded API bill.
const GLOBAL_DAILY_LIMIT = Number(process.env.AI_GLOBAL_DAILY_LIMIT ?? 2000);

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Thrown when a daily allowance is used up. */
export class QuotaError extends Error {}

/**
 * Takes one request of today's allowance, before the model is called, so that requests sent at once
 * cannot all use the last one. Returns the day it was taken from.
 */
async function claimSlot(userId: string): Promise<string> {
  const day = today();
  await getDb().transaction(async (tx) => {
    // The whole site's ceiling is a sum over rows, so claims take turns.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('ai_usage'))`);
    const [{ total }] = await tx
      .select({ total: sql<number>`coalesce(sum(${aiUsage.requests}), 0)` })
      .from(aiUsage)
      .where(eq(aiUsage.day, day));
    if (Number(total) >= GLOBAL_DAILY_LIMIT) throw new QuotaError('the tutor has reached its daily limit for everyone; try again tomorrow');
    const claimed = await tx
      .insert(aiUsage)
      .values({ userId, day, requests: 1 })
      .onConflictDoUpdate({
        target: [aiUsage.userId, aiUsage.day],
        set: { requests: sql`${aiUsage.requests} + 1` },
        setWhere: sql`${aiUsage.requests} < ${DAILY_LIMIT}`
      })
      .returning({ requests: aiUsage.requests });
    if (!claimed.length || DAILY_LIMIT < 1) throw new QuotaError(`daily AI limit reached (${DAILY_LIMIT})`);
  });
  return day;
}

/** Runs one model call within the learner's daily allowance. A call that fails does not count. */
export async function metered<T extends ChatResult>(userId: string, job: Job, call: () => Promise<T>): Promise<T> {
  const day = await claimSlot(userId);
  const mine = and(eq(aiUsage.userId, userId), eq(aiUsage.day, day));
  let reply: T;
  try {
    reply = await call();
  } catch (e) {
    await getDb()
      .update(aiUsage)
      .set({ requests: sql`${aiUsage.requests} - 1` })
      .where(mine);
    throw e;
  }
  await getDb()
    .update(aiUsage)
    .set({
      inputTokens: sql`${aiUsage.inputTokens} + ${reply.inputTokens}`,
      outputTokens: sql`${aiUsage.outputTokens} + ${reply.outputTokens}`,
      jobs: sql`jsonb_set(${aiUsage.jobs}, ARRAY[${job}::text], to_jsonb(coalesce((${aiUsage.jobs}->>${job}::text)::int, 0) + 1))`
    })
    .where(mine);
  return reply;
}

/** Answered requests per job in a month ('2026-12'). */
export async function callsByJob(month: string): Promise<Record<string, number>> {
  const { rows } = await getDb().execute(sql`
    SELECT j.key AS job, sum(j.value::int) AS calls FROM ai_usage, jsonb_each_text(ai_usage.jobs) j
    WHERE ai_usage.day LIKE ${month + '-%'} GROUP BY j.key`);
  return Object.fromEntries(rows.map((r) => [r.job as string, Number(r.calls)]));
}
