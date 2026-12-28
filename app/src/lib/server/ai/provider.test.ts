import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { costUsd, priceFor } from './budget';
import { aiAvailable, chat } from './provider';
import { JOBS, routeFor, type Route } from './routes';

// Start every test unconfigured, whatever the shell (scripts/dev-env.sh) exports.
beforeEach(() => {
  for (const name of ['AI_PROVIDER', 'ANTHROPIC_API_KEY', 'AI_BASE_URL', 'AI_MODEL', 'AI_ROUTES', 'AI_PRICES', 'AI_MONTHLY_BUDGET_USD'])
    vi.stubEnv(name, undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const routes = (table: unknown) => vi.stubEnv('AI_ROUTES', JSON.stringify(table));

describe('routeFor', () => {
  it('is the mock outside production and none in production when nothing is set', async () => {
    expect(routeFor('tutor_chat')?.provider).toBe('mock');
    vi.stubEnv('NODE_ENV', 'production');
    expect(routeFor('tutor_chat')).toBeNull();
    expect(await aiAvailable('tutor_chat')).toBe(false);
  });
  it('falls back to the single-provider variables for an unlisted job', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-x');
    routes({ exam_scoring: { provider: 'anthropic', model: 'claude-haiku-5-5', maxTokens: 123, thinking: 'high' } });
    expect(routeFor('exam_scoring')).toMatchObject({ model: 'claude-haiku-5-5', maxTokens: 123, thinking: 'high' });
    expect(routeFor('tutor_chat')).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-6', thinking: 'off' });
  });
  it('has no default local model', () => {
    vi.stubEnv('AI_BASE_URL', 'http://ollama:11434/v1');
    expect(routeFor('tutor_chat')).toBeNull();
    vi.stubEnv('AI_MODEL', 'some-model');
    expect(routeFor('tutor_chat')).toMatchObject({ provider: 'openai-compat', model: 'some-model' });
  });
  it('lets a job be switched off', () => {
    routes({ tutor_chat: 'none' });
    expect(routeFor('tutor_chat')).toBeNull();
    expect(routeFor('explain_mistake')).not.toBeNull();
  });
  it.each([
    ['AI_ROUTES', '{'],
    ['AI_ROUTES', '[]'],
    ['AI_ROUTES', 'null'],
    ['AI_ROUTES', '{"tutor-chat":"none"}'],
    ['AI_ROUTES', '{"tutor_chat":{"provider":"anthropic"}}'],
    ['AI_ROUTES', '{"tutor_chat":{"provider":"mock","maxTokens":-1}}'],
    ['AI_ROUTES', '{"tutor_chat":{"provider":"mock","maxtokens":1}}'],
    ['AI_ROUTES', '{"exam_scoring":{"provider":"nobody","model":"m"}}'],
    ['AI_PROVIDER', 'antrhopic'],
    ['AI_PRICES', '{'],
    ['AI_PRICES', '[]'],
    ['AI_PRICES', '{"m":{"inPerMTok":-1,"outPerMTok":1}}'],
    ['AI_MONTHLY_BUDGET_USD', '5 dollars'],
    ['AI_MONTHLY_BUDGET_USD', '-1']
  ])('switches every job off for %s=%s, though a key is set', (name, value) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-x');
    vi.stubEnv(name, value);
    for (const job of JOBS) expect(routeFor(job)).toBeNull();
  });
  it.each([
    ['AI_PROVIDER', 'mock'],
    ['AI_ROUTES', '{"tutor_chat":{"provider":"mock"}}']
  ])('refuses the mock in production (%s)', (name, value) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-x');
    vi.stubEnv(name, value);
    for (const job of JOBS) expect(routeFor(job)).toBeNull();
  });
  it('logs a bad setting once, without its value', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('AI_PRICES', '{sk-secret');
    routeFor('tutor_chat');
    routeFor('tutor_chat');
    expect(log.mock.calls.length).toBeLessThanOrEqual(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain('sk-secret');
  });
});

describe('cost', () => {
  const route = (provider: Route['provider'], model: string): Route => ({ provider, model, maxTokens: 1, thinking: 'off' });
  it('is priced per million tokens and rounded up to four decimals', () => {
    expect(costUsd({ inPerMTok: 2, outPerMTok: 10 }, 3000, 1500)).toBe(0.021);
    expect(costUsd({ inPerMTok: 0.1, outPerMTok: 0.5 }, 350, 250)).toBe(0.0002);
    expect(costUsd({ inPerMTok: 0, outPerMTok: 0 }, 1e6, 1e6)).toBe(0);
  });
  it('takes AI_PRICES over the defaults, and only a local model may have no price', () => {
    expect(priceFor(route('anthropic', 'claude-sonnet-5-6'))).toEqual({ inPerMTok: 2, outPerMTok: 10 });
    expect(priceFor(route('anthropic', 'unpriced'))).toBeNull();
    expect(priceFor(route('openai-compat', 'unpriced'))).toEqual({ inPerMTok: 0, outPerMTok: 0 });
    vi.stubEnv('AI_PRICES', '{"unpriced":{"inPerMTok":1,"outPerMTok":2}}');
    expect(priceFor(route('anthropic', 'unpriced'))).toEqual({ inPerMTok: 1, outPerMTok: 2 });
  });
});

describe('chat', () => {
  it('returns the mock reply with token counts', async () => {
    const r = await chat([{ role: 'user', content: 'Szia!' }], { job: 'tutor_chat' });
    expect(r.text).toContain('MOCK_TUTOR_REPLY');
    expect(r.provider).toBe('mock');
    expect(r.outputTokens).toBeGreaterThan(0);
  });

  const local = () =>
    routes({ tutor_chat: { provider: 'openai-compat', model: 'm', baseUrl: 'http://local/v1', maxTokens: 50 } });
  const answer = (content: string, finish_reason: string) =>
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ choices: [{ message: { content }, finish_reason }] }));

  it('sends the route limit and switches thinking off', async () => {
    local();
    const fetch = answer('Szia!', 'stop');
    await chat([{ role: 'user', content: 'Szia!' }], { job: 'tutor_chat' });
    expect(JSON.parse(fetch.mock.calls[0][1]!.body as string)).toMatchObject({ max_tokens: 50, reasoning_effort: 'none' });
  });
  it.each([
    ['', 'stop'],
    ['Half a sent', 'length']
  ])('treats the reply %j (%s) as a failure', async (content, stop) => {
    local();
    answer(content, stop);
    await expect(chat([{ role: 'user', content: 'Szia!' }], { job: 'tutor_chat' })).rejects.toThrow('no complete reply');
  });
});
