import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { inspect } from 'node:util';
import { sql } from 'drizzle-orm';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { POST } from '../../../routes/api/tutor/+server';
import { getDb } from '#lib/server/db/index.ts';
import { aiAvailable, monthBudget, release, reserve, settle } from './budget';
import { chat } from './provider';

// 1,000,000 output tokens at these prices cost exactly 1 dollar.
const KEY = 'sk-dummy-key-0123456789';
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

  it('counts a reservation older than five minutes as spent, and corrects it once if it is settled late', async () => {
    const old = await take();
    for (let i = 0; i < 4; i++) await take();
    await getDb().execute(sql`UPDATE ai_reservations SET created_at = now() - interval '6 minutes' WHERE id = ${old.id}`);
    expect(await figures()).toEqual({ spent: 1, reserved: 4 });
    await expect(take()).rejects.toMatchObject({ reason: 'budget' });
    expect(await figures()).toEqual({ spent: 1, reserved: 4 });
    await settle(old, 0, 250_000);
    await settle(old, 0, 250_000);
    expect(await figures()).toEqual({ spent: 0.25, reserved: 4 });
  });

  it('never lets spent plus reserved pass the cap', async () => {
    await settle(await take(), 0, 1_000_000);
    const results = await Promise.allSettled(Array.from({ length: 10 }, take));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(4);
    expect(await figures()).toEqual({ spent: 1, reserved: 4 });
  });

  it('reserves by the bytes of the real prompt', async () => {
    vi.stubEnv('AI_PRICES', '{"fake":{"inPerMTok":1,"outPerMTok":0}}');
    let held = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      held = (await figures()).reserved;
      return Response.json({ content: [{ text: 'Szia!' }], usage: { input_tokens: 1, output_tokens: 1 } });
    });
    await chat([{ role: 'user', content: '€'.repeat(200_000) }], { job: 'tutor_chat' });
    expect(held).toBeGreaterThanOrEqual(0.6);
  });

  it.each([
    ['an error that echoes it', () => Promise.resolve(new Response(`bad key ${KEY}`, { status: 401 }))],
    ['a failed request that quotes it', () => Promise.reject(new TypeError(`"${KEY}" is an invalid header value`))],
    ['a reply that is not JSON', () => Promise.resolve(new Response(KEY))],
    ['a stop reason that is it', () => Promise.resolve(Response.json({ content: [], stop_reason: KEY }))]
  ])('keeps the key out of logs and responses after %s', async (_, answer) => {
    vi.stubEnv('ANTHROPIC_API_KEY', KEY);
    vi.spyOn(globalThis, 'fetch').mockImplementation(answer);
    const lines = ['log', 'warn', 'error'].map((m) => vi.spyOn(console, m as 'log').mockImplementation(() => {}));
    const user = await getOrCreateUserByEmail(`ai-key-${Date.now()}@example.com`);
    const request = new Request('http://test/api/tutor', {
      method: 'POST',
      body: JSON.stringify({ history: [{ role: 'user', content: 'Szia!' }] })
    });
    const failure = await Promise.resolve(POST({ locals: { user }, request } as unknown as Parameters<typeof POST>[0])).catch(
      (e) => e
    );
    expect(failure.status).toBe(502);
    const logged = inspect(lines.flatMap((l) => l.mock.calls), { depth: 10 });
    expect(logged).toContain('tutor error');
    expect(logged + JSON.stringify(failure)).not.toContain(KEY);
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
