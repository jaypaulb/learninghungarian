/**
 * The monthly money cap. The worst-case cost of a call is reserved in one atomic update before it
 * and settled to the real cost after it, so parallel requests cannot pass AI_MONTHLY_BUDGET_USD.
 */
import { sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { AiUnavailableError, routeFor, type Job, type Route } from './routes';

export interface Price {
  inPerMTok: number;
  outPerMTok: number;
}

// Anthropic's list prices on 2026-12-27 (docs/ai-bench). AI_PRICES overrides them.
const DEFAULT_PRICES: Record<string, Price> = {
  'claude-haiku-5-5': { inPerMTok: 0.1, outPerMTok: 0.5 },
  'claude-sonnet-5-6': { inPerMTok: 2, outPerMTok: 10 }
};

// The largest tutor request (12 messages of 4,000 characters), for "could one more call fit?".
const MAX_INPUT_TOKENS = 50_000;

export function monthlyCap(): number {
  const cap = Number(process.env.AI_MONTHLY_BUDGET_USD || 0);
  return Number.isFinite(cap) && cap > 0 ? cap : 0;
}

/** The route's price, or null for a hosted model that has none. */
export function priceFor(route: Route): Price | null {
  let price: Price | undefined;
  try {
    price = { ...DEFAULT_PRICES, ...JSON.parse(process.env.AI_PRICES || '{}') }[route.model];
  } catch (e) {
    console.error('AI_PRICES is not valid JSON:', e);
    return null;
  }
  if (!price) return route.provider === 'anthropic' ? null : { inPerMTok: 0, outPerMTok: 0 };
  const ok = [price.inPerMTok, price.outPerMTok].every((n) => Number.isFinite(n) && n >= 0);
  return ok ? price : null;
}

/** Rounded up to the four decimals the columns hold, so rounding never favours the cap. */
export function costUsd(price: Price, inputTokens: number, outputTokens: number): number {
  const units = (inputTokens * price.inPerMTok + outputTokens * price.outPerMTok) / 100;
  return Math.max(0, Math.ceil(units - 1e-6)) / 10_000;
}

/** The route and price of a call that may be paid for; throws otherwise. */
function payable(job: Job): { route: Route; price: Price } {
  const route = routeFor(job);
  if (!route) throw new AiUnavailableError('not_configured');
  const price = priceFor(route);
  if (!price) {
    console.error(`AI: no price for ${route.model}; add it to AI_PRICES`);
    throw new AiUnavailableError('no_price');
  }
  if (route.provider === 'anthropic' && !monthlyCap()) throw new AiUnavailableError('budget');
  return { route, price };
}

const thisMonth = () => new Date().toISOString().slice(0, 7);
const STALE = sql`created_at < now() - interval '5 minutes'`;

/** This month's figures. Reservations older than five minutes no longer count. */
export async function monthBudget(month = thisMonth()) {
  const row = (
    await getDb().execute(sql`
      SELECT spent_usd AS spent,
        reserved_usd - (SELECT coalesce(sum(usd), 0) FROM ai_reservations WHERE month = ${month} AND ${STALE}) AS reserved
      FROM ai_budget WHERE month = ${month}`)
  ).rows[0];
  return { month, cap: monthlyCap(), spent: Number(row?.spent ?? 0), reserved: Number(row?.reserved ?? 0) };
}

export async function aiAvailable(job: Job): Promise<boolean> {
  try {
    const { route, price } = payable(job);
    const cost = costUsd(price, MAX_INPUT_TOKENS, route.maxTokens);
    if (!cost) return true;
    const { cap, spent, reserved } = await monthBudget();
    return spent + reserved + cost <= cap + 1e-9;
  } catch (e) {
    if (e instanceof AiUnavailableError) return false;
    throw e;
  }
}

export interface Reservation {
  /** null for a free call, which reserves nothing. */
  id: string | null;
  month: string;
  usd: number;
  price: Price;
}

/** Releases what a process that died mid-call left behind. */
async function releaseStale() {
  await getDb().execute(sql`
    WITH gone AS (DELETE FROM ai_reservations WHERE ${STALE} RETURNING month, usd),
    totals AS (SELECT month, sum(usd) AS usd FROM gone GROUP BY month)
    UPDATE ai_budget b SET reserved_usd = b.reserved_usd - totals.usd FROM totals WHERE b.month = totals.month`);
}

export async function reserve(job: Job, estInputTokens: number, maxOutputTokens: number): Promise<Reservation> {
  const { price } = payable(job);
  const month = thisMonth();
  const usd = costUsd(price, estInputTokens, maxOutputTokens);
  if (!usd) return { id: null, month, usd, price };
  await releaseStale();
  const id = await getDb().transaction(async (tx) => {
    await tx.execute(sql`INSERT INTO ai_budget (month) VALUES (${month}) ON CONFLICT DO NOTHING`);
    // The row lock makes parallel callers queue and test the cap against each other's reservations.
    const room = await tx.execute(sql`
      UPDATE ai_budget SET reserved_usd = reserved_usd + ${usd}::numeric
      WHERE month = ${month} AND spent_usd + reserved_usd + ${usd}::numeric <= ${monthlyCap()}::numeric
      RETURNING month`);
    if (!room.rows.length) throw new AiUnavailableError('budget');
    const row = await tx.execute(
      sql`INSERT INTO ai_reservations (month, usd) VALUES (${month}, ${usd}::numeric) RETURNING id`
    );
    return row.rows[0].id as string;
  });
  return { id, month, usd, price };
}

/** Moves the real cost to spent and frees the rest. A row already released as stale is not freed twice. */
async function close({ id, month }: Reservation, spent: number) {
  if (!id) return;
  await getDb().execute(sql`
    WITH gone AS (DELETE FROM ai_reservations WHERE id = ${id} RETURNING usd)
    UPDATE ai_budget SET reserved_usd = reserved_usd - coalesce((SELECT usd FROM gone), 0),
      spent_usd = spent_usd + ${spent}::numeric
    WHERE month = ${month}`);
}

/** Without usage numbers from the provider, the whole reservation counts as spent. */
export async function settle(reservation: Reservation, actualIn?: number, actualOut?: number) {
  const known = actualIn !== undefined && actualOut !== undefined;
  await close(reservation, known ? costUsd(reservation.price, actualIn, actualOut) : reservation.usd);
}

export const release = (reservation: Reservation) => close(reservation, 0);
