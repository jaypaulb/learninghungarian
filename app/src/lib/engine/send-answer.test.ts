import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { answersSent, newAnswerEvent, sendAnswer } from './send-answer';
import { invalidateAll } from '$app/navigation';

vi.mock('$app/navigation', () => ({ invalidateAll: vi.fn() }));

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
