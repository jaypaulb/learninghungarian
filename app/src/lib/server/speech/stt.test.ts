import { recordingForm, recordingIn, refuseLargeRecording } from './recording';
import { afterEach, expect, it, vi } from 'vitest';
import { DailySpeechLimit, reserveDaily, resolveSttProvider } from './stt';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('counts whole seconds per learner until UTC midnight', () => {
  vi.stubEnv('STT_DAILY_SECONDS_PER_LEARNER', '10');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2099-06-01T23:59:59Z'));
  const user = crypto.randomUUID();
  reserveDaily(user, 7);
  expect(() => reserveDaily(user, 4)).toThrow(DailySpeechLimit);
  reserveDaily(user, 3);
  expect(() => reserveDaily(user, 1)).toThrow(DailySpeechLimit);
  reserveDaily(crypto.randomUUID(), 10);
  vi.setSystemTime(new Date('2099-06-02T00:00:00Z'));
  reserveDaily(user, 10);
});

it.each([undefined, '0', '-1', '1.5', 'bad'])('defaults the daily limit to 600 for %s', (value) => {
  vi.stubEnv('STT_DAILY_SECONDS_PER_LEARNER', value);
  const user = crypto.randomUUID();
  reserveDaily(user, 600);
  expect(() => reserveDaily(user, 1)).toThrow(DailySpeechLimit);
});

for (const mode of ['production', 'test']) {
  for (const url of [undefined, 'http://localhost']) {
    for (const key of [undefined, 'test-only']) {
      const fallback = mode === 'production' ? null : 'mock';
      it.each([
        [undefined, url ? 'whisper' : fallback],
        ['whisper', url ? 'whisper' : fallback],
        ['elevenlabs', key ? 'elevenlabs' : null],
        ['mock', fallback]
      ] as const)(mode + ' with URL=' + !!url + ' and key=' + !!key + ' selects %s -> %s', (provider, expected) => {
        vi.stubEnv('NODE_ENV', mode);
        vi.stubEnv('STT_BASE_URL', url);
        vi.stubEnv('ELEVENLABS_API_KEY', key);
        vi.stubEnv('STT_PROVIDER', provider);
        expect(resolveSttProvider()).toBe(expected);
      });
    }
  }
}

it('refuses oversized bodies and the 21st recording before reading it', async () => {
  vi.stubEnv('AUTH_RATE_LIMIT', 'on');
  const user = crypto.randomUUID();
  const request = new Request('http://localhost', { headers: { 'content-length': String(512 * 1024 + 1) } });
  expect(() => refuseLargeRecording(request)).toThrow(expect.objectContaining({ status: 413 }));
  // What the Node adapter lets in, and the largest recording that fits in it.
  expect(() => refuseLargeRecording(new Request('http://localhost', { headers: { 'content-length': String(512 * 1024) } }))).not.toThrow();
  const form = new FormData();
  form.set('audio', new Blob([new Uint8Array(508 * 1024 + 1)]));
  expect(() => recordingIn(form)).toThrow(expect.objectContaining({ status: 413 }));
  const read = vi.spyOn(request, 'formData').mockResolvedValue(new FormData());
  for (let i = 0; i < 20; i++) await recordingForm(user, request);
  await expect(recordingForm(user, request)).rejects.toMatchObject({ status: 429 });
  expect(read).toHaveBeenCalledTimes(20);
});
