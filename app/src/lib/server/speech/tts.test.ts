import { afterEach, describe, expect, it, vi } from 'vitest';
import { speak } from './tts';
import { POST } from '../../../routes/api/speak/+server';

// The cases that call ElevenLabs need the database: tts.integration.test.ts.
const noFetch = () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('speak without a usable setup', () => {
  it('returns the silent MP3 clip when there is no key', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', '');
    const fetchMock = noFetch();
    const audio = await speak('Jó napot!', 'f', 'u1');
    expect(audio.length).toBeGreaterThan(500);
    expect(Buffer.from(audio.slice(0, 3)).toString()).toBe('ID3');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws in production when there is no key', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', '');
    vi.stubEnv('NODE_ENV', 'production');
    await expect(speak('Jó napot!', 'f', 'u1')).rejects.toThrow('ELEVENLABS_API_KEY is not set');
  });

  it('refuses a key that is not one line, without repeating it', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'dummy-one\ndummy-two');
    vi.stubEnv('SPEECH_MONTHLY_CHARACTERS', '100');
    const fetchMock = noFetch();
    const failed = await speak('Szia', 'f', 'u1').catch((e) => e);
    expect(failed.message).toContain('not a single line');
    expect(String(failed.stack)).not.toContain('dummy');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([undefined, '', '0', '-5', '1e999', 'many', '1.5'])('buys nothing with a monthly limit of %s', async (limit) => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'dummy');
    vi.stubEnv('SPEECH_MONTHLY_CHARACTERS', limit);
    const fetchMock = noFetch();
    await expect(speak('Szia', 'f', 'u1')).rejects.toThrow('SPEECH_MONTHLY_CHARACTERS');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

it('switches replies off when a person’s daily limit is not a number', async () => {
  vi.stubEnv('ELEVENLABS_API_KEY', 'dummy');
  vi.stubEnv('SPEECH_MONTHLY_CHARACTERS', '100');
  vi.stubEnv('SPEECH_DAILY_CHARACTERS', 'many');
  const fetchMock = noFetch();
  await expect(speak('Szia', 'f', 'u1')).rejects.toThrow('SPEECH_DAILY_CHARACTERS');
  expect(fetchMock).not.toHaveBeenCalled();
});

describe('POST /api/speak', () => {
  const call = (body: unknown, userId: string | null = 'u1') =>
    POST({
      locals: { user: userId ? { id: userId } : null },
      request: new Request('http://x/api/speak', { method: 'POST', body: JSON.stringify(body) })
    } as never) as Promise<Response>;

  it('needs a signed-in learner', async () => {
    await expect(call({ text: 'Szia', voice: 'f' }, null)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects bad and over-long input', async () => {
    for (const voice of ['anna', 'n', 'f2', undefined]) await expect(call({ text: 'Szia', voice })).rejects.toMatchObject({ status: 400 });
    await expect(call({ text: ' ?! ', voice: 'f' })).rejects.toMatchObject({ status: 400 });
    await expect(call({ text: 'Szia\u0001', voice: 'f' })).rejects.toMatchObject({ status: 400 });
    await expect(call({ text: 'a'.repeat(401), voice: 'f' })).rejects.toMatchObject({ status: 413 });
  });

  it('answers 503 when spoken replies are off', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'dummy');
    vi.stubEnv('SPEECH_MONTHLY_CHARACTERS', '0');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(call({ text: 'Szia', voice: 'f' }, 'off')).rejects.toMatchObject({
      status: 503,
      body: { message: 'Spoken replies are unavailable right now.' }
    });
    log.mockRestore();
  });

  it('returns audio, and stops one learner at 60 a minute', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', '');
    vi.stubEnv('AUTH_RATE_LIMIT', '');
    for (let i = 0; i < 60; i++) {
      const res = await call({ text: 'Szia', voice: 'm' }, 'busy');
      expect(res.headers.get('content-type')).toBe('audio/mpeg');
    }
    await expect(call({ text: 'Szia', voice: 'm' }, 'busy')).rejects.toMatchObject({ status: 429 });
    expect((await call({ text: 'Szia', voice: 'm' }, 'other')).status).toBe(200);
  });
});
