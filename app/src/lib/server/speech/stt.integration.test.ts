import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { checkRecording } from './recording';
import { speechAvailable, transcribe } from './stt';

const audio = new Blob([readFileSync('e2e/fixtures/recording/silence.webm')]);
const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

describe.skipIf(!process.env.DATABASE_URL)('learner speech through ElevenLabs', () => {
  let userId: string;
  beforeEach(async () => {
    userId = crypto.randomUUID();
    vi.stubEnv('STT_DAILY_SECONDS_PER_LEARNER', '600');
    vi.stubGlobal('fetch', send.mockReset().mockImplementation(async () => Response.json({ text: '  hello  ' })));
    vi.stubEnv('STT_PROVIDER', 'elevenlabs');
    vi.stubEnv('ELEVENLABS_API_KEY', 'test-only');
    vi.stubEnv('STT_MONTHLY_SECONDS', '1');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2099-12-31T23:59:59Z'));
    await getDb().execute(sql`DELETE FROM speech_months WHERE month IN ('stt:2099-12', 'stt:2100-01')`);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('sends only decoded audio and the clip checker settings', async () => {
    await expect(transcribe(userId, audio, 'ignore me', true)).resolves.toEqual({ provider: 'elevenlabs', transcript: 'hello' });
    expect(send).toHaveBeenCalledOnce();
    const [url, init] = send.mock.calls[0];
    expect(url).toBe('https://api.elevenlabs.io/v1/speech-to-text');
    expect(init).toMatchObject({ method: 'POST', headers: { 'xi-api-key': 'test-only' }, redirect: 'error' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(Object.fromEntries(init.body as FormData)).toEqual({
      file: expect.objectContaining({ type: 'audio/wav', name: 'speech.wav' }),
      model_id: 'scribe_v3', language_code: 'hu', tag_audio_events: 'false'
    });
  });

  it('allows only one caller the last second, then starts fresh at midnight UTC', async () => {
    expect(await speechAvailable()).toBe(true);
    const results = await Promise.allSettled([transcribe(userId, audio), transcribe(userId, audio)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(send).toHaveBeenCalledOnce();
    expect(await speechAvailable()).toBe(false);
    vi.setSystemTime(new Date('2100-01-01T00:00:00Z'));
    expect(await speechAvailable()).toBe(true);
    await transcribe(userId, audio);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('refuses a second simultaneous recording before reserving monthly seconds', async () => {
    vi.stubEnv('STT_DAILY_SECONDS_PER_LEARNER', '1');
    vi.stubEnv('STT_MONTHLY_SECONDS', '10');
    const form = new FormData();
    form.set('audio', audio);
    const results = await Promise.allSettled([checkRecording(userId, form), checkRecording(userId, form)]);
    const message = "You have used today's speech checking. It comes back tomorrow.";
    expect(results).toContainEqual(expect.objectContaining({ status: 'fulfilled' }));
    expect(results.find((r) => r.status === 'rejected')?.reason).toMatchObject({
      status: 429, body: { message: message + ' Type your reply instead.' }
    });
    await expect(checkRecording(userId, form, true)).rejects.toMatchObject({ status: 429, body: { message } });
    expect(send).toHaveBeenCalledOnce();
    const { rows } = await getDb().execute(sql`SELECT characters FROM speech_months WHERE month = 'stt:2099-12'`);
    expect(Number(rows[0].characters)).toBe(1);
  });

  it('returns the daily second when the month refuses a recording', async () => {
    vi.stubEnv('STT_DAILY_SECONDS_PER_LEARNER', '1');
    await transcribe(crypto.randomUUID(), audio);
    await expect(transcribe(userId, audio)).rejects.toThrow('unavailable');
    vi.stubEnv('STT_MONTHLY_SECONDS', '2');
    await transcribe(userId, audio);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each(['0', '-1', '1.5', undefined])('sends nothing for limit %s', async (value) => {
    vi.stubEnv('STT_MONTHLY_SECONDS', value);
    expect(await speechAvailable()).toBe(false);
    await expect(transcribe(userId, audio)).rejects.toThrow('unavailable');
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['HTTP error', () => new Response('test-only', { status: 429 })],
    ['empty transcript', () => Response.json({ text: ' ' })],
    ['timeout', () => { throw new DOMException('test-only', 'TimeoutError'); }]
  ] as const)('counts a send on %s and hides provider details', async (_, reply) => {
    send.mockImplementationOnce(async () => reply());
    await expect(transcribe(userId, audio)).rejects.toThrow(/^ElevenLabs (transcription failed|gave no usable transcript)$/);
    expect(await speechAvailable()).toBe(false);
  });
});
