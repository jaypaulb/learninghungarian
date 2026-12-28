import { describe, expect, it, vi } from 'vitest';
import { submitWriting } from '$lib/server/writing/submissions';
import { MAX_CHARS } from '$lib/writing';
import { POST } from './+server';

vi.mock('$lib/features', () => ({ isSwitchedOff: () => false }));
vi.mock('$lib/server/writing/submissions', () => ({ SubmissionLimitError: class extends Error {}, submitWriting: vi.fn() }));

const post = (text: string) =>
  POST({
    locals: { user: { id: '00000000-0000-4000-8000-000000000001' } },
    request: new Request('http://test/api/writing', {
      method: 'POST',
      body: JSON.stringify({ promptId: 'a1-introduce-yourself', text, eventId: crypto.randomUUID() })
    })
  } as unknown as Parameters<typeof POST>[0]);

describe('POST /api/writing', () => {
  it('refuses an over-long text before anything is saved or reserved', async () => {
    await expect(post('a'.repeat(MAX_CHARS + 1))).rejects.toMatchObject({ status: 400 });
    expect(submitWriting).not.toHaveBeenCalled();
    expect((await post('a'.repeat(MAX_CHARS))).status).toBe(200);
  });
});
