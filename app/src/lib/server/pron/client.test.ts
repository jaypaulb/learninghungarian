import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const wav = new Blob(['x'], { type: 'audio/wav' });
const logged = vi.spyOn(console, 'error');
let client: typeof import('./client');

beforeEach(async () => {
  vi.resetModules(); // what the service judges is remembered
  client = await import('./client');
  logged.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function serve(answer: () => Promise<Response>) {
  vi.stubEnv('PRON_BASE_URL', 'http://pron.test:8002');
  const fetch = vi.fn(answer);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('off', () => {
  it.each([
    ['unset', '', 'test'],
    ['the mock in production', 'mock', 'production']
  ])('%s: nothing is offered', async (_, url, env) => {
    vi.stubEnv('PRON_BASE_URL', url);
    vi.stubEnv('NODE_ENV', env);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(client.pronunciationOn()).toBe(false);
    expect(await client.judged()).toEqual({});
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('mock', () => {
  it('hears the other word, and has no remark on a sentence', async () => {
    vi.stubEnv('PRON_BASE_URL', 'mock');
    expect(await client.saidOther(wav, 'bal', 'bál')).toBe(true);
    expect(await client.sentenceRemark(wav, 'Szép.')).toBeNull();
    expect(Object.keys(await client.judged()).sort()).toEqual(['e', 's', 'sz', 'é']);
  });
});

describe('service', () => {
  it('asks once what is judged, and sends the words with the recording', async () => {
    const fetch = serve(async () => Response.json({ judged: { a: ['á'] }, other: true, remark: null }));
    expect(await Promise.all([client.judged(), client.judged()])).toEqual([{ a: ['á'] }, { a: ['á'] }]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await client.saidOther(wav, 'bal', 'bál')).toBe(true);
    const [url, init] = fetch.mock.lastCall as unknown as [string, RequestInit];
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ expected: 'bal', other: 'bál' });
    expect(init).toMatchObject({ method: 'POST', body: wav });
    const remark = { word: 'szép', sound: 'é', heard: 'e' };
    fetch.mockResolvedValue(Response.json({ remark }));
    expect(await client.sentenceRemark(wav, 'Szép.')).toEqual(remark);
  });

  it.each([
    ['is not there', async () => Promise.reject(new TypeError('fetch failed: titkos'))],
    ['is too slow', async () => Promise.reject(new DOMException('titkos', 'TimeoutError'))],
    ['is busy', async () => new Response('titkos', { status: 503 })],
    ['answers nonsense', async () => new Response('titkos')]
  ])('%s: no remark, no error, and nothing of the learner in the log', async (_, answer) => {
    const fetch = serve(answer);
    expect(await client.judged()).toEqual({});
    expect(await client.judged()).toEqual({}); // remembered, so the next page does not wait
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await client.saidOther(wav, 'bal', 'bál')).toBe(false);
    expect(await client.sentenceRemark(wav, 'Szép.')).toBeNull();
    expect(logged).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/titkos|bal|Szép/);
  });
});
