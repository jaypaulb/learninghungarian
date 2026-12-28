import { afterEach, describe, expect, it, vi } from 'vitest';
import { speak } from './tts';
import { POST } from '../../../routes/api/speak/+server';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('speak', () => {
  it('returns the silent MP3 clip when no service is configured', async () => {
    vi.stubEnv('TTS_BASE_URL', '');
    const audio = await speak('Jó napot!', 'anna');
    expect(audio.length).toBeGreaterThan(500);
    expect(Buffer.from(audio.slice(0, 3)).toString()).toBe('ID3');
  });

  it('throws in production when no service is configured', async () => {
    vi.stubEnv('TTS_BASE_URL', '');
    vi.stubEnv('NODE_ENV', 'production');
    await expect(speak('Jó napot!', 'anna')).rejects.toThrow('TTS_BASE_URL');
  });

  it('posts to the service when configured', async () => {
    vi.stubEnv('TTS_BASE_URL', 'http://tts.test');
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3])));
    vi.stubGlobal('fetch', fetchMock);
    expect([...(await speak('Szia', 'imre'))]).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenCalledWith('http://tts.test/speak', expect.objectContaining({ method: 'POST' }));
  });
});

describe('POST /api/speak', () => {
  const call = (body: unknown, userId: string | null = 'u1') =>
    POST({
      locals: { user: userId ? { id: userId } : null },
      request: new Request('http://x/api/speak', { method: 'POST', body: JSON.stringify(body) })
    } as never) as Promise<Response>;

  it('needs a signed-in learner', async () => {
    await expect(call({ text: 'Szia', voice: 'anna' }, null)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects bad and over-long input', async () => {
    await expect(call({ text: 'Szia', voice: 'zoe' })).rejects.toMatchObject({ status: 400 });
    await expect(call({ text: ' ?! ', voice: 'anna' })).rejects.toMatchObject({ status: 400 });
    await expect(call({ text: 'Szia\u0001', voice: 'anna' })).rejects.toMatchObject({ status: 400 });
    await expect(call({ text: 'a'.repeat(401), voice: 'anna' })).rejects.toMatchObject({ status: 413 });
  });

  it('turns line breaks into spaces before sending', async () => {
    vi.stubEnv('TTS_BASE_URL', 'http://tts.test');
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1])));
    vi.stubGlobal('fetch', fetchMock);
    await call({ text: 'Szia!\n\nSzia!', voice: 'anna' }, 'lines');
    expect(fetchMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ body: JSON.stringify({ text: 'Szia! Szia!', voice: 'anna' }) }));
  });

  it('returns audio, and stops one learner at 60 a minute', async () => {
    vi.stubEnv('TTS_BASE_URL', '');
    vi.stubEnv('AUTH_RATE_LIMIT', '');
    for (let i = 0; i < 60; i++) {
      const res = await call({ text: 'Szia', voice: 'anna' }, 'busy');
      expect(res.headers.get('content-type')).toBe('audio/mpeg');
    }
    await expect(call({ text: 'Szia', voice: 'anna' }, 'busy')).rejects.toMatchObject({ status: 429 });
    expect((await call({ text: 'Szia', voice: 'anna' }, 'other')).status).toBe(200);
  });
});
