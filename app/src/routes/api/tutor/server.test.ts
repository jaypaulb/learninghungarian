import { describe, it, expect, vi, afterEach } from 'vitest';
import { AiUnavailableError } from '#lib/server/ai/provider.ts';
import { metered } from '#lib/server/ai/metering.ts';
import { POST } from './+server';

vi.mock('#lib/server/ai/tutor.ts', () => ({
  tutorReply: vi.fn(async () => {
    throw new AiUnavailableError();
  })
}));
vi.mock('#lib/server/ai/metering.ts', () => ({
  QuotaError: class extends Error {},
  metered: vi.fn((_user: string, _job: string, call: () => unknown) => call())
}));

const post = () =>
  POST({
    locals: { user: { id: 'u' } },
    request: new Request('http://test/api/tutor', {
      method: 'POST',
      body: JSON.stringify({ history: [{ role: 'user', content: 'Szia!' }] })
    })
  } as unknown as Parameters<typeof POST>[0]);

describe('POST /api/tutor with no AI configured', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('answers 503, not 429, to a learner who has used up the day', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    for (const name of ['AI_PROVIDER', 'ANTHROPIC_API_KEY', 'AI_BASE_URL', 'AI_ROUTES']) vi.stubEnv(name, '');
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'ai_unavailable' });
    expect(metered).not.toHaveBeenCalled();
  });

  it('answers 503 ai_unavailable when the call itself finds no AI', async () => {
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'ai_unavailable' });
  });
});
