import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import v8 from 'node:v8';
import vm from 'node:vm';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { fetchWhole } from '../../../scripts/fetch-whole.mjs';
import { scribe } from '../../../scripts/voices.mjs';

// A server whose answers begin, and then come a byte at a time without an end.
let base: string;
let reading = 0;
let hungUp = 0;
const server = createServer((request, response) => {
  request.resume();
  if (request.url === '/moved') return void response.writeHead(302, { location: '/' }).end();
  if (request.url === '/whole') return void response.writeHead(200, { 'x-name': 'kept' }).end('{"text":"szép"}');
  response.writeHead(request.url === '/refused' ? 429 : 200);
  response.write('{');
  reading++;
  const drip = setInterval(() => response.write(' '), 50);
  response.on('close', () => (clearInterval(drip), hungUp++));
});
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => (server.closeAllConnections(), void server.close()));
beforeEach(() => void (reading = hungUp = 0));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('answers with the status, the headers and the whole body', async () => {
  const res = await fetchWhole(`${base}/whole`, {}, 5000);
  expect([res.status, res.headers.get('x-name'), await res.json()]).toEqual([200, 'kept', { text: 'szép' }]);
});

it('gives up at the deadline and hangs up, also when memory is cleaned up meanwhile', async () => {
  v8.setFlagsFromString('--expose_gc');
  const clean = setInterval(vm.runInNewContext('gc') as () => void, 100); // this is what an AbortSignal.timeout does not survive
  const from = performance.now();
  await expect(fetchWhole(base, {}, 1000)).rejects.toMatchObject({ name: 'TimeoutError' });
  clearInterval(clean);
  expect(performance.now() - from).toBeLessThan(2500);
  await vi.waitFor(() => expect(hungUp).toBe(1));
});

it('does not read a refusal, a redirect or more than it may', async () => {
  const res = await fetchWhole(`${base}/refused`, {}, 5000);
  expect([res.status, await res.text()]).toEqual([429, '']);
  await expect(fetchWhole(`${base}/moved`, {}, 5000)).rejects.toThrow(TypeError);
  await expect(fetchWhole(base, {}, 5000, 5)).rejects.toThrow(RangeError);
  await vi.waitFor(() => expect(hungUp).toBe(2));
});

it('the transcription by ElevenLabs ends after a minute, whatever still comes', async () => {
  const real = fetch;
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => real(url.replace('https://api.elevenlabs.io', base), init));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let ended: unknown;
  const heard = scribe('test-only', new Blob(['x']), 'speech.wav').then((r) => r.json()).catch((e) => (ended = e.name));
  while (!reading) await new Promise((r) => setImmediate(r));
  await vi.advanceTimersByTimeAsync(59_900);
  expect(ended).toBeUndefined();
  await vi.advanceTimersByTimeAsync(200);
  await heard;
  expect(ended).toBe('TimeoutError');
  vi.useRealTimers();
  await vi.waitFor(() => expect(hungUp).toBe(1));
});
