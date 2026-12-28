import { describe, it, expect, vi, afterEach } from 'vitest';
import { AiUnavailableError } from '$lib/server/ai/provider';
import { checkQuota, recordUsage, QuotaError } from '$lib/server/ai/metering';
import { POST } from './+server';

vi.mock('$lib/server/ai/tutor', () => ({
  tutorReply: vi.fn(async () => {
    throw new AiUnavailableError();
  })
}));
vi.mock('$lib/server/ai/metering', () => ({
  QuotaError: class extends Error {},
  checkQuota: vi.fn(),
  recordUsage: vi.fn()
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
    vi.mocked(checkQuota).mockRejectedValue(new QuotaError('used up'));
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'ai_unavailable' });
    expect(checkQuota).not.toHaveBeenCalled();
    vi.mocked(checkQuota).mockReset();
  });

  it('answers 503 ai_unavailable and counts nothing', async () => {
    const res = await post();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'ai_unavailable' });
    expect(recordUsage).not.toHaveBeenCalled();
  });
});
