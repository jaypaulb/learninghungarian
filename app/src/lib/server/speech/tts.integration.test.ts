import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { POST } from '../../../routes/api/speak/+server';
import { REPLY_MODEL, VOICES } from '../../../../scripts/voices.mjs';
import { DayLimitError, keep, speak as speakFor } from './tts';

const KEY = 'dummy-key-0123456789';
const mp3 = (...bytes: number[]) => new Response(new Uint8Array(bytes), { headers: { 'content-type': 'audio/mpeg' } });
/** Stands in for ElevenLabs: nothing here may reach the real one. */
const answer = (reply: () => Response | Promise<Response>) => {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => reply());
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
const used = async () => Number((await getDb().execute(sql`SELECT sum(characters) AS n FROM speech_months WHERE month NOT LIKE 'stt:%'`)).rows[0].n ?? 0);
const today = async (userId: string) =>
  Number((await getDb().execute(sql`SELECT characters FROM speech_days WHERE user_id = ${userId}`)).rows[0]?.characters ?? 0);
const person = async () => (await getOrCreateUserByEmail(`speech-${crypto.randomUUID()}@example.com`)).id;
let me = '';
const speak = (text: string, voice: 'f' | 'm', userId = me) => speakFor(text, voice, userId);
const clips = async () => Number((await getDb().execute(sql`SELECT count(*) AS n FROM speech_clips`)).rows[0].n);

describe.skipIf(!process.env.DATABASE_URL)('spoken replies through ElevenLabs', () => {
  let log: MockInstance<typeof console.error>;
  beforeEach(async () => {
    await getDb().execute(sql`DELETE FROM speech_clips`);
    await getDb().execute(sql`DELETE FROM speech_months WHERE month NOT LIKE 'stt:%'`);
    me = await person();
    vi.stubEnv('ELEVENLABS_API_KEY', KEY);
    vi.stubEnv('SPEECH_MONTHLY_CHARACTERS', '20');
    log = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    expect(JSON.stringify(log.mock.calls.map((c) => c.map((x) => (x instanceof Error ? `${x.stack} ${x.cause}` : x))))).not.toContain(KEY);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends the text, the voice and the model, and nothing else', async () => {
    const fetchMock = answer(() => mp3(1, 2, 3));
    expect([...(await speak('Szia!', 'm'))]).toEqual([1, 2, 3]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://api.elevenlabs.io/v1/text-to-speech/${VOICES.m.id}?output_format=mp3_44100_128`);
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { 'xi-api-key': KEY } });
    expect(JSON.parse(init.body as string)).toEqual({ text: 'Szia!', model_id: REPLY_MODEL, language_code: 'hu', voice_settings: { stability: 1 } });
    expect(await used()).toBe(5);
  });

  it('buys the same text in the same voice once', async () => {
    const fetchMock = answer(() => mp3(1, 2, 3));
    await speak('Szia!', 'f');
    expect([...(await speak('Szia!', 'f'))]).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await speak('Szia!', 'm');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await used()).toBe(10);
  });

  it('buys one clip for two requests at the same time', async () => {
    let done = (_: Response) => {};
    const fetchMock = answer(() => new Promise<Response>((resolve) => (done = resolve)));
    const both = [speak('Szia!', 'f'), speak('Szia!', 'f')];
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    done(mp3(7));
    expect((await Promise.all(both)).map((a) => [...a])).toEqual([[7], [7]]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await used()).toBe(5);
  });

  it('calls nobody once the limit is reached, and still plays what it has', async () => {
    const fetchMock = answer(() => mp3(1));
    // Five characters each: four of ten fit.
    const all = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => speak(`Szi${i}!`, 'f')));
    expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(await used()).toBe(20);
    await expect(speak('Nem!', 'f')).rejects.toThrow('monthly limit');
    const first = all.findIndex((r) => r.status === 'fulfilled');
    expect([...(await speak(`Szi${first}!`, 'f'))]).toEqual([1]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('refuses one text longer than the whole limit', async () => {
    const fetchMock = answer(() => mp3(1));
    await expect(speak('a'.repeat(21), 'f')).rejects.toThrow('monthly limit');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await used()).toBe(0);
  });

  it('gives back what a refused request reserved, and only that', async () => {
    for (const [status, counted] of [[401, 0], [429, 0], [422, 0], [500, 5], [503, 10]]) {
      answer(() => new Response(`body with ${KEY}`, { status }));
      const failed = await speak('Szia!', 'f').catch((e) => e);
      expect(failed.message).toBe(`ElevenLabs answered HTTP ${status}`);
      expect(await used()).toBe(counted);
      expect(await today(me)).toBe(counted);
    }
    expect(await clips()).toBe(0);
  });

  it('keeps counting a call that broke off or did not answer with audio, and shows no key', async () => {
    answer(() => Promise.reject(new Error(`bad header ${KEY}`)));
    const failed = await speak('Szia!', 'f').catch((e) => e);
    expect(failed.message).toBe('ElevenLabs: no complete answer');
    expect(failed.cause).toBeUndefined();
    answer(() => new Response('{}', { headers: { 'content-type': 'application/json' } }));
    await expect(speak('Szia!', 'f')).rejects.toThrow('not audio');
    answer(() => mp3());
    await expect(speak('Szia!', 'f')).rejects.toThrow('not audio');
    expect(await used()).toBe(15);
    expect(await clips()).toBe(0);
  });

  it('drops the least recently played clips first', async () => {
    answer(() => mp3(1, 2, 3, 4));
    for (const text of ['Egy', 'Két', 'Hat']) await speak(text, 'f');
    await speak('Egy', 'f'); // played again: now the newest
    await keep('new', new Uint8Array([5]), 9);
    const fetchMock = answer(() => mp3(9));
    expect([...(await speak('Egy', 'f'))]).toEqual([1, 2, 3, 4]);
    expect([...(await speak('Hat', 'f'))]).toEqual([1, 2, 3, 4]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect([...(await speak('Két', 'f'))]).toEqual([9]);
  });

  it('stays within the size limit when clips arrive together', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, i) => keep(`clip${i}`, new Uint8Array(100), 350)));
    expect(await clips()).toBe(3);
  });

  it('stops one person at their daily characters, also in parallel, and nobody else', async () => {
    vi.stubEnv('SPEECH_MONTHLY_CHARACTERS', '1000');
    vi.stubEnv('SPEECH_DAILY_CHARACTERS', '20');
    const fetchMock = answer(() => mp3(1));
    const all = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => speak(`Szi${i}!`, 'f')));
    expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(4);
    for (const r of all) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(DayLimitError);
    // What was refused counts for the month neither.
    expect([await today(me), await used(), fetchMock.mock.calls.length]).toEqual([20, 20, 4]);

    const other = await person();
    await speak('Jó!', 'f', other);
    expect(await today(other)).toBe(3);
    // A kept clip costs nothing, so it still plays.
    await speak('Jó!', 'f');
    expect([await today(me), await used(), fetchMock.mock.calls.length]).toEqual([20, 23, 5]);
  });

  it('counts nothing for the day when the month is full', async () => {
    answer(() => mp3(1));
    await expect(speak('a'.repeat(21), 'f')).rejects.not.toBeInstanceOf(DayLimitError);
    expect(await today(me)).toBe(0);
  });

  it('lets a second person have the line that the first may not buy', async () => {
    vi.stubEnv('SPEECH_DAILY_CHARACTERS', '5');
    const fetchMock = answer(() => mp3(1));
    await speak('Szia!', 'f');
    const other = await person();
    const [mine, theirs] = await Promise.allSettled([speak('Nem!', 'f'), speak('Nem!', 'f', other)]);
    expect(mine).toMatchObject({ status: 'rejected', reason: expect.any(DayLimitError) });
    expect(theirs.status).toBe('fulfilled');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect([await today(me), await today(other)]).toEqual([5, 4]);
  });

  describe('POST /api/speak', () => {
    const call = (text: string) =>
      POST({
        locals: { user: { id: me } },
        request: new Request('http://x/api/speak', { method: 'POST', body: JSON.stringify({ text, voice: 'f' }) })
      } as never) as Promise<Response>;

    it('turns line breaks and tag brackets into spaces before sending', async () => {
      const fetchMock = answer(() => mp3(1));
      await call('Szia!\n\n[nevet] <b>Jó!');
      expect(JSON.parse(fetchMock.mock.calls[0][1].body as string).text).toBe('Szia! nevet b Jó!');
    });

    it('answers 429 with the reason when today’s allowance is used up', async () => {
      vi.stubEnv('SPEECH_DAILY_CHARACTERS', '4');
      const fetchMock = answer(() => mp3(1));
      await expect(call('Szia!')).rejects.toMatchObject({ status: 429, body: { message: expect.stringContaining('today’s allowance') } });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
    });

    it('answers 503 over the limit and when ElevenLabs fails', async () => {
      const unavailable = { status: 503, body: { message: 'Spoken replies are unavailable right now.' } };
      const fetchMock = answer(() => mp3(1));
      await expect(call('a'.repeat(21))).rejects.toMatchObject(unavailable);
      expect(fetchMock).not.toHaveBeenCalled();
      answer(() => new Response(KEY, { status: 500 }));
      await expect(call('Szia!')).rejects.toMatchObject(unavailable);
    });
  });
});
