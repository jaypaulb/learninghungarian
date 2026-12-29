/**
 * The monthly money cap. The worst-case cost of a call is reserved in one atomic update before it
 * and settled to the real cost after it, so parallel requests cannot pass AI_MONTHLY_BUDGET_USD.
 */
import { sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { AiUnavailableError, routeFor, settings, type Job, type Price, type Route } from './routes';

// Anthropic's list prices on 2026-12-27 (docs/ai-bench). AI_PRICES overrides them.
const DEFAULT_PRICES: Record<string, Price> = {
  'claude-haiku-5-5': { inPerMTok: 0.1, outPerMTok: 0.5 },
  'claude-sonnet-5-6': { inPerMTok: 2, outPerMTok: 10 }
};

// The largest tutor request, for "could one more call fit?": 12 messages of 4,000 characters at up
// to 3 bytes each, plus the system prompt. A real call reserves by its own size.
const MAX_INPUT_TOKENS = 150_000;

export const monthlyCap = (): number => settings()?.cap ?? 0;

/** The route's price, or null for a hosted model that has none. */
export function priceFor(route: Route): Price | null {
  const config = settings();
  if (!config) return null;
  const prices = { ...DEFAULT_PRICES, ...config.prices };
  if (Object.hasOwn(prices, route.model)) return prices[route.model];
  return route.provider === 'anthropic' ? null : { inPerMTok: 0, outPerMTok: 0 };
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
    console.error(`AI: the model for ${job} has no price; add it to AI_PRICES`);
    throw new AiUnavailableError('no_price');
  }
  if (route.provider === 'anthropic' && !monthlyCap()) throw new AiUnavailableError('budget');
  return { route, price };
}

const thisMonth = () => new Date().toISOString().slice(0, 7);
const STALE = sql`NOT expired AND created_at < now() - interval '5 minutes'`;

/** This month's figures. A reservation older than five minutes counts as spent, not as reserved. */
export async function monthBudget(month = thisMonth()) {
  const row = (
    await getDb().execute(sql`
      SELECT spent_usd + stale.usd AS spent, reserved_usd - stale.usd AS reserved
      FROM ai_budget,
        (SELECT coalesce(sum(usd), 0) AS usd FROM ai_reservations WHERE month = ${month} AND ${STALE}) stale
      WHERE ai_budget.month = ${month}`)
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

/**
 * Closes what a dead or hung request left open. The provider may have billed it, so its worst case
 * counts as spent. The row stays, so that a late settlement can still correct the figure.
 */
async function expireStale() {
  await getDb().execute(sql`
    WITH gone AS (UPDATE ai_reservations SET expired = true WHERE ${STALE} RETURNING month, usd),
    totals AS (SELECT month, sum(usd) AS usd FROM gone GROUP BY month)
    UPDATE ai_budget b SET reserved_usd = b.reserved_usd - totals.usd, spent_usd = b.spent_usd + totals.usd
    FROM totals WHERE b.month = totals.month`);
}

export async function reserve(job: Job, estInputTokens: number, maxOutputTokens: number): Promise<Reservation> {
  const { price } = payable(job);
  const month = thisMonth();
  const usd = costUsd(price, estInputTokens, maxOutputTokens);
  if (!usd) return { id: null, month, usd, price };
  await expireStale();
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

/** Books the real cost, once: the row is gone afterwards. An expired one was already counted in full. */
async function close({ id, month }: Reservation, spent: number) {
  if (!id) return;
  await getDb().execute(sql`
    WITH gone AS (DELETE FROM ai_reservations WHERE id = ${id} RETURNING usd, expired)
    UPDATE ai_budget SET
      reserved_usd = reserved_usd - coalesce((SELECT usd FROM gone WHERE NOT expired), 0),
      spent_usd = spent_usd
        + coalesce((SELECT ${spent}::numeric - CASE WHEN expired THEN usd ELSE 0 END FROM gone), 0)
    WHERE month = ${month}`);
}

/** Without usage numbers from the provider, the whole reservation counts as spent. */
export async function settle(reservation: Reservation, actualIn?: number, actualOut?: number) {
  const known = actualIn !== undefined && actualOut !== undefined;
  await close(reservation, known ? costUsd(reservation.price, actualIn, actualOut) : reservation.usd);
}

export const release = (reservation: Reservation) => close(reservation, 0);
