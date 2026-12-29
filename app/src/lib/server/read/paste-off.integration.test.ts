import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { PASTES_PER_HOUR } from '#lib/read/paste.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { POST } from '../../../routes/api/read/analyze/+server';

vi.mock('#lib/features.ts', () => ({ isSwitchedOff: () => false }));

describe.skipIf(!process.env.DATABASE_URL)('reading a pasted text with an empty dictionary', () => {
  useOwnDatabase('paste_off');

  it('answers 503, asks the language service nothing and counts no attempt', async () => {
    vi.stubEnv('NLP_BASE_URL', 'http://nlp.test');
    vi.stubEnv('AUTH_RATE_LIMIT', '');
    const service = vi.fn();
    vi.stubGlobal('fetch', service);
    const user = { id: randomUUID() };
    for (let i = 0; i <= PASTES_PER_HOUR; i++) {
      const request = new Request('http://localhost/api/read/analyze', { method: 'POST', body: JSON.stringify({ text: 'Szia!' }) });
      const event = { request, locals: { user }, setHeaders: () => {} };
      await expect(POST(event as unknown as Parameters<typeof POST>[0])).rejects.toMatchObject({ status: 503 });
    }
    expect(service).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});
