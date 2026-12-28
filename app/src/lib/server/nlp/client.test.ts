import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyze, spell } from './client';

beforeEach(() => vi.stubEnv('NLP_BASE_URL', ''));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('mock (NLP_BASE_URL unset)', () => {
  it('splits on spaces and lowercases the lemma', async () => {
    const [sentence] = (await analyze(' Olvasom  a könyvet. ')).sentences;
    expect(sentence.text).toBe('Olvasom  a könyvet.');
    expect(sentence.tokens.map((t) => [t.text, t.lemma, t.start, t.end, t.alpha])).toEqual([
      ['Olvasom', 'olvasom', 1, 8, true],
      ['a', 'a', 10, 11, true],
      ['könyvet.', 'könyvet.', 12, 20, false]
    ]);
  });

  it('has no sentences for blank text and no spelling mistakes', async () => {
    expect(await analyze('  ')).toEqual({ sentences: [] });
    expect(await spell(['xqzt'])).toEqual({ unknown: [] });
  });

  it('is refused in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await expect(analyze('ház')).rejects.toThrow('NLP_BASE_URL is not configured');
    await expect(spell(['ház'])).rejects.toThrow('NLP_BASE_URL is not configured');
  });
});

describe('service', () => {
  const serve = (response: Response) => {
    vi.stubEnv('NLP_BASE_URL', 'http://nlp.test:8001');
    const fetch = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('posts the words', async () => {
    const fetch = serve(Response.json({ unknown: ['xqzt'] }));
    expect(await spell(['ház', 'xqzt'])).toEqual({ unknown: ['xqzt'] });
    expect(fetch.mock.calls[0][0]).toBe('http://nlp.test:8001/spell');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ words: ['ház', 'xqzt'] });
  });

  it('turns code point offsets into string indexes', async () => {
    const span = { text: 'ház', start: 2, end: 5 };
    serve(Response.json({ sentences: [{ ...span, tokens: [{ ...span }] }] }));
    const text = '😀 ház';
    const [sentence] = (await analyze(text)).sentences;
    expect(text.slice(sentence.start, sentence.end)).toBe('ház');
    expect(text.slice(sentence.tokens[0].start, sentence.tokens[0].end)).toBe('ház');
  });

  it('throws the status and the first 200 characters of the body', async () => {
    serve(new Response('x'.repeat(300), { status: 413 }));
    await expect(analyze('ház')).rejects.toThrow(new Error(`nlp HTTP 413: ${'x'.repeat(200)}`));
  });
});
