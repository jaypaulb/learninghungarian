import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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
    expect(await client.sentenceHint(wav, 'Szép.')).toEqual({ judged: true, remark: null });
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
    fetch.mockResolvedValue(Response.json({ judged: true, remark }));
    expect(await client.sentenceHint(wav, 'Szép.')).toEqual({ judged: true, remark });
    for (const judged of [true, false, null]) {
      fetch.mockResolvedValue(Response.json({ judged, remark: null }));
      expect(await client.sentenceHint(wav, 'Szép.')).toEqual({ judged, remark: null });
    }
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
  ])('%s: not judged, no error, and nothing of the learner in the log', async (_, answer) => {
    const fetch = serve(answer);
    expect(await client.judged()).toEqual({});
    expect(await client.judged()).toEqual({}); // remembered, so the next page does not wait
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await client.saidOther(wav, 'bal', 'bál')).toBeNull();
    expect(await client.sentenceHint(wav, 'Szép.')).toEqual({ judged: false, remark: null });
    expect(await client.contrasts()).toEqual({ judged: {}, words: [], sentences: [] });
    expect(logged).toHaveBeenCalledTimes(2); // a sentence is not sent to a service that is away
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/titkos|bal|Szép/);
  });

  it.each([
    ['null', null],
    ['{}', {}],
    ['a word that is not in the text', { judged: true, remark: { word: 'titkos', sound: 'é', heard: 'e' } }],
    ['a sound that is not in the word', { judged: true, remark: { word: 'szép', sound: 'e', heard: 'é' } }],
    ['a contrast nobody asked for', { judged: true, remark: { word: 'szép', sound: 'sz', heard: 's' } }],
    ['the sound that was right', { judged: true, remark: { word: 'szép', sound: 'é', heard: 'é' } }],
    ['a remark on what was not judged', { judged: false, remark: { word: 'szép', sound: 'é', heard: 'e' } }],
    ['a remark in parts', { judged: true, remark: { word: 'szép' } }]
  ])('no remark on a sentence when the service answers with %s', async (_, answer) => {
    serve(async () => Response.json(HEALTH)).mockResolvedValueOnce(Response.json(HEALTH)).mockResolvedValueOnce(Response.json(answer));
    expect(await client.sentenceHint(wav, 'Szép ház.')).toEqual({ judged: false, remark: null });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/titkos|szép/i);
  });

  it('a sentence is not sent when the service judges none', async () => {
    const fetch = serve(async () => Response.json({ ...HEALTH, sentences: [] }));
    expect(await client.sentenceHint(wav, 'Szép.')).toEqual({ judged: null, remark: null });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

it('gives up at the deadline on an answer that comes a byte at a time, and hangs up', { timeout: 20_000 }, async () => {
  let hungUp = 0;
  const server = createServer((request, response) => {
    request.resume();
    response.writeHead(200, { 'content-type': 'application/json' });
    if (request.url === '/health') return void response.end(JSON.stringify(HEALTH));
    response.write('{');
    const drip = setInterval(() => response.write(' '), 100);
    response.on('close', () => (clearInterval(drip), hungUp++));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  vi.stubEnv('PRON_BASE_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  const timed = async (ask: Promise<unknown>) => {
    const from = performance.now();
    return [await ask, Math.round((performance.now() - from) / 1000)];
  };
  // The real deadlines, 5 and 10 seconds: a shorter one would not show that the reading is stopped.
  const got = await Promise.all([timed(client.saidOther(wav, 'fel', 'fél')), timed(client.sentenceHint(wav, 'Szép.'))]);
  expect(got).toEqual([[null, 5], [{ judged: false, remark: null }, 10]]);
  await vi.waitFor(() => expect(hungUp).toBe(2));
  server.close();
});
