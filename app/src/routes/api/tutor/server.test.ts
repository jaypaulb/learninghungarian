import { describe, it, expect, vi } from 'vitest';
import { AiUnavailableError } from '$lib/server/ai/provider';
import { recordUsage } from '$lib/server/ai/metering';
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

describe('POST /api/tutor with no AI configured', () => {
  it('answers 503 ai_unavailable and counts nothing', async () => {
    const request = new Request('http://test/api/tutor', {
      method: 'POST',
      body: JSON.stringify({ history: [{ role: 'user', content: 'Szia!' }] })
    });
    const res = await POST({ locals: { user: { id: 'u' } }, request } as unknown as Parameters<typeof POST>[0]);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'ai_unavailable' });
    expect(recordUsage).not.toHaveBeenCalled();
  });
});
