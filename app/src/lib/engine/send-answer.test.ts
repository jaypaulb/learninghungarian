import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { forget, keep, waiting } from '#lib/offline/queue.ts';
import type { Waiting } from '#lib/offline/db.ts';
import { answersSent, newAnswerEvent, sendAnswer, sendWaiting } from './send-answer';
import { invalidateAll } from '$app/navigation';
import { get } from 'svelte/store';
import { unsaved } from '#lib/offline/status.ts';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));

// The device's store, as a list. The real one is tested in e2e/offline.spec.ts.
let stored: Waiting[] = [];
vi.mock('#lib/offline/queue.ts', () => ({
  keep: vi.fn(async (event: Waiting) => void stored.push(event)),
  forget: vi.fn(async (ids: string[]) => void (stored = stored.filter((e) => !ids.includes(e.eventId)))),
  waiting: vi.fn(async (accountId: string) => stored.filter((e) => e.accountId === accountId))
}));
beforeEach(() => {
  stored = [];
});

describe('sendAnswer', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(invalidateAll).mockClear();
    vi.stubGlobal('fetch', fetchMock.mockReset());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const send = async () => {
    const body = { exerciseId: 'x', result: 'correct', ...newAnswerEvent() };
    const sent = sendAnswer('/api/attempts', body);
    await vi.runAllTimersAsync();
    await sent;
    return body;
  };

  it('sends once when it works', async () => {
    fetchMock.mockResolvedValue(new Response('{}'));
    await send();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends the same event again after a lost connection and a server error', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValue(new Response('{}'));
    const body = await send();
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([body, body, body]);
  });

  it('gives up after three retries, without throwing', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await send();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it.each([400, 401, 409, 429])('does not repeat a refused request (%i)', async (status) => {
    fetchMock.mockResolvedValue(new Response('', { status }));
    await send();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // 409 means another account is signed in now: the page reads its data again
    expect(invalidateAll).toHaveBeenCalledTimes(status === 409 ? 1 : 0);
  });
});

describe('answersSent', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('waits for an answer on its way, and not when there is none', async () => {
    let arrive!: (r: Response) => void;
    vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => (arrive = resolve)));
    await answersSent();
    sendAnswer('/api/attempts', { ...newAnswerEvent() });
    let settled = false;
    const wait = answersSent().then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    arrive(new Response('{}'));
    await wait;
    expect(settled).toBe(true);
  });
});

describe('an answer that cannot be sent', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchMock.mockReset());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const answer = async (url = '/api/attempts', what: Record<string, unknown> = { exerciseId: 'x' }) => {
    const body = { ...what, result: 'correct', ...newAnswerEvent('ann') };
    const sent = sendAnswer(url, body);
    await vi.runAllTimersAsync();
    await sent;
    return body;
  };
  const asked = () => fetchMock.mock.calls.map(([url, init]) => [url, JSON.parse(init.body)]);

  it('is on the device before the server has answered, and goes when it has', async () => {
    let arrive!: (r: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (arrive = resolve)));
    const sent = sendAnswer('/api/attempts', { exerciseId: 'x', ...newAnswerEvent('ann') });
    await vi.advanceTimersByTimeAsync(0);
    expect(stored).toHaveLength(1);
    arrive(new Response('{}'));
    await sent;
    await vi.runAllTimersAsync();
    expect(stored).toEqual([]);
  });

  it.each([[400, 0], [404, 0], [409, 0], [412, 0], [401, 1], [429, 1], [503, 1]])('after %i, %i are kept', async (status, left) => {
    fetchMock.mockImplementation(async () => new Response('', { status }));
    await answer();
    expect(stored).toHaveLength(left);
  });

  it('is sent later, exercises together and anything else to its own address', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    const one = await answer();
    const drill = await answer('/api/attempts', { ref: 'drill:1' });
    const dictated = await answer('/api/attempts', { ref: 'story:s:s1', answer: 'jo' });
    const two = await answer();
    fetchMock.mockReset().mockImplementation(async () => new Response('{}'));
    expect(await sendWaiting('bob')).toBe(false);
    expect(await sendWaiting('ann')).toBe(true);
    expect(asked()).toEqual([
      ['/api/attempts', drill],
      ['/api/attempts', dictated],
      ['/api/progress/merge', { accountId: 'ann', events: [one, two] }]
    ]);
    expect(stored).toEqual([]);
    expect(await sendWaiting('ann')).toBe(false);
  });

  it('is sent when the connection comes back while an earlier try is still failing', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await answer();
    let fail!: (e: Error) => void;
    fetchMock.mockReset().mockReturnValueOnce(new Promise<Response>((_, reject) => (fail = reject)));
    const first = sendWaiting('ann'); // begins without a connection
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockImplementation(async () => new Response('{}')); // the connection is back
    const second = sendWaiting('ann');
    fail(new TypeError('offline'));
    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(stored).toEqual([]);
  });

  it('stays when another account turns out to be signed in, or the connection is lost again', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await answer();
    for (const status of [401, 409, 412, 429, 500]) {
      fetchMock.mockReset().mockImplementation(async () => new Response('', { status }));
      expect(await sendWaiting('ann')).toBe(false);
    }
    fetchMock.mockReset().mockRejectedValue(new TypeError('offline'));
    expect(await sendWaiting('ann')).toBe(false);
    expect(stored).toHaveLength(1);
  });

  it('is not held back by one that the server cannot read', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await answer('/api/attempts', { exerciseId: 'bad' });
    const good = await answer();
    fetchMock.mockReset().mockImplementation(async (_, init) => new Response('{}', { status: init.body.includes('"bad"') ? 400 : 200 }));
    expect(await sendWaiting('ann')).toBe(true);
    expect(asked().at(-1)).toEqual(['/api/progress/merge', { accountId: 'ann', events: [good] }]);
    expect(stored).toEqual([]);
  });

  it('goes as soon as a later answer gets through', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await answer();
    fetchMock.mockReset().mockImplementation(async () => new Response('{}'));
    await answer();
    expect(asked().map(([url]) => url)).toEqual(['/api/attempts', '/api/progress/merge']);
    expect(stored).toEqual([]);
  });

  it('is held by the page, which can say so, when it can be neither sent nor kept', async () => {
    vi.mocked(keep).mockRejectedValue(new Error('full'));
    fetchMock.mockRejectedValue(new TypeError('offline'));
    const body = { exerciseId: 'x', result: 'correct', ...newAnswerEvent('ann') };
    const sent = sendAnswer('/api/attempts', body);
    await vi.advanceTimersByTimeAsync(0);
    expect(get(unsaved)).toBe(1); // at once, not after the retries
    await vi.advanceTimersByTimeAsync(10_000);
    await sent;
    expect(get(unsaved)).toBe(1);
    fetchMock.mockReset().mockImplementation(async () => new Response('{}'));
    await vi.runAllTimersAsync();
    expect(asked()).toEqual([['/api/progress/merge', { accountId: 'ann', events: [body] }]]);
    expect(get(unsaved)).toBe(0);
    vi.mocked(keep).mockImplementation(async (event) => void stored.push(event));
  });

  it('is sent as ever where the browser keeps nothing', async () => {
    vi.mocked(keep).mockRejectedValueOnce(new Error('blocked'));
    vi.mocked(forget).mockClear();
    fetchMock.mockImplementation(async () => new Response('{}'));
    await answer();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(forget).not.toHaveBeenCalled();
    vi.mocked(waiting).mockRejectedValueOnce(new Error('blocked'));
    expect(await sendWaiting('ann')).toBe(false);
  });
});
