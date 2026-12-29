import { recordingForm, refuseLargeRecording } from './recording';
import { afterEach, expect, it, vi } from 'vitest';
import { resolveSttProvider } from './stt';

afterEach(() => { vi.unstubAllEnvs(); });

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
  const request = new Request('http://localhost', { headers: { 'content-length': '3000000' } });
  expect(() => refuseLargeRecording(request)).toThrow(expect.objectContaining({ status: 413 }));
  const read = vi.spyOn(request, 'formData').mockResolvedValue(new FormData());
  for (let i = 0; i < 20; i++) await recordingForm(user, request);
  await expect(recordingForm(user, request)).rejects.toMatchObject({ status: 429 });
  expect(read).toHaveBeenCalledTimes(20);
});
