import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { aiAvailable, monthBudget, release, reserve, settle } from './budget';
import { chat } from './provider';

// 1,000,000 output tokens at these prices cost exactly 1 dollar.
const PRICES = '{"fake":{"inPerMTok":0,"outPerMTok":1}}';
const take = () => reserve('tutor_chat', 0, 1_000_000);
const figures = async () => {
  const { spent, reserved } = await monthBudget();
  return { spent, reserved };
};
const say = () => chat([{ role: 'user', content: 'Szia!' }], { job: 'tutor_chat' });

describe.skipIf(!process.env.DATABASE_URL)('ai budget', () => {
  beforeEach(async () => {
    await getDb().execute(sql`DELETE FROM ai_reservations`);
    await getDb().execute(sql`DELETE FROM ai_budget`);
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-x');
    vi.stubEnv('AI_PRICES', PRICES);
    vi.stubEnv('AI_ROUTES', '{"tutor_chat":{"provider":"anthropic","model":"fake","maxTokens":1000000}}');
    vi.stubEnv('AI_MONTHLY_BUDGET_USD', '5');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('lets exactly five of twenty parallel reservations through a cap that fits five', async () => {
    const results = await Promise.allSettled(Array.from({ length: 20 }, take));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5);
    for (const r of results) if (r.status === 'rejected') expect(r.reason).toMatchObject({ reason: 'budget' });
    expect(await figures()).toEqual({ spent: 0, reserved: 5 });
    expect(await aiAvailable('tutor_chat')).toBe(false);
  });

  it('settles to the real cost, or to the reservation without usage, and releases', async () => {
    await settle(await take(), 10, 250_000);
    expect(await figures()).toEqual({ spent: 0.25, reserved: 0 });
    await settle(await take());
    await release(await take());
    expect(await figures()).toEqual({ spent: 1.25, reserved: 0 });
  });

  it('releases the reservation when the call times out', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    await expect(say()).rejects.toThrow('timed out');
    expect(await figures()).toEqual({ spent: 0, reserved: 0 });
  });

  it('releases the reservation of an empty reply and records what it cost', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ content: [], stop_reason: 'max_tokens', usage: { input_tokens: 9, output_tokens: 500_000 } })
    );
    await expect(say()).rejects.toThrow('no complete reply');
    expect(await figures()).toEqual({ spent: 0.5, reserved: 0 });
  });

  it('releases a reservation older than five minutes at the next one, and counts it no longer', async () => {
    const old = await take();
    for (let i = 0; i < 4; i++) await take();
    await getDb().execute(sql`UPDATE ai_reservations SET created_at = now() - interval '6 minutes' WHERE id = ${old.id}`);
    expect((await figures()).reserved).toBe(4);
    await take();
    expect((await figures()).reserved).toBe(5);
    // Settling late adds the cost without freeing the money a second time.
    await settle(old, 0, 1_000_000);
    expect(await figures()).toEqual({ spent: 1, reserved: 5 });
  });

  it('keeps a hosted route off at a cap of zero and never blocks a free local one', async () => {
    vi.stubEnv('AI_MONTHLY_BUDGET_USD', '0');
    expect(await aiAvailable('tutor_chat')).toBe(false);
    await expect(say()).rejects.toMatchObject({ reason: 'budget' });
    vi.stubEnv('AI_ROUTES', '{"tutor_chat":{"provider":"openai-compat","model":"local","baseUrl":"http://local/v1"}}');
    expect(await aiAvailable('tutor_chat')).toBe(true);
    expect((await take()).id).toBeNull();
  });
});
