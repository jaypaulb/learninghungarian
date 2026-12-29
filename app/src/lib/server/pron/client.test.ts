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

const HEALTH = { judged: { e: ['é'], é: ['e'] }, words: ['e/é'], sentences: ['e/é'] };

describe('service', () => {
  it('asks once what is judged, and sends the words with the recording', async () => {
    const fetch = serve(async () => Response.json(HEALTH));
    expect(await Promise.all([client.judged(), client.judged()])).toEqual([HEALTH.judged, HEALTH.judged]);
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockResolvedValue(Response.json({ other: true }));
    expect(await client.saidOther(wav, 'bal', 'bál')).toBe(true);
    const [url, init] = fetch.mock.lastCall as unknown as [string, RequestInit];
    expect(url).toBe('http://pron.test:8002/word'); // no word in the address, which ends up in logs
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(await (init.body as Blob).text()).toBe('{"expected":"bal","other":"bál"}\nx');
    const remark = { word: 'szép', sound: 'é', heard: 'e' };
    fetch.mockResolvedValue(Response.json({ remark }));
    expect(await client.sentenceRemark(wav, 'Szép.')).toEqual(remark);
  });

  it.each([
    ['is not there', async () => Promise.reject(new TypeError('fetch failed: titkos'))],
    ['is too slow', async () => Promise.reject(new DOMException('titkos', 'TimeoutError'))],
    ['is busy', async () => new Response('titkos', { status: 503 })],
    ['answers nonsense', async () => new Response('titkos')],
    ['answers {}', async () => Response.json({})],
    ['answers null', async () => Response.json(null)],
    ['answers with the wrong kinds of value', async () => Response.json({ judged: { titkos: 'x' }, words: 'e/é', sentences: [1], other: 'yes', remark: 'titkos' })],
    ['answers without an end', async () => new Response(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(4000).fill(32)) }))]
  ])('%s: no remark, no error, and nothing of the learner in the log', async (_, answer) => {
    const fetch = serve(answer);
    expect(await client.judged()).toEqual({});
    expect(await client.judged()).toEqual({}); // remembered, so the next page does not wait
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await client.saidOther(wav, 'bal', 'bál')).toBe(false);
    expect(await client.sentenceRemark(wav, 'Szép.')).toBeNull();
    expect(await client.contrasts()).toEqual({ judged: {}, words: [], sentences: [] });
    expect(logged).toHaveBeenCalledTimes(2); // a sentence is not sent to a service that judges none
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/titkos|bal|Szép/);
  });

  it.each([
    ['null', null],
    ['{}', {}],
    ['a word that is not in the text', { remark: { word: 'titkos', sound: 'é', heard: 'e' } }],
    ['a sound that is not in the word', { remark: { word: 'szép', sound: 'e', heard: 'é' } }],
    ['a contrast nobody asked for', { remark: { word: 'szép', sound: 'sz', heard: 's' } }],
    ['the sound that was right', { remark: { word: 'szép', sound: 'é', heard: 'é' } }],
    ['a remark in parts', { remark: { word: 'szép' } }]
  ])('no remark on a sentence when the service answers with %s', async (_, answer) => {
    serve(async () => Response.json(HEALTH)).mockResolvedValueOnce(Response.json(HEALTH)).mockResolvedValueOnce(Response.json(answer));
    expect(await client.sentenceRemark(wav, 'Szép ház.')).toBeNull();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/titkos|szép/i);
  });
});
