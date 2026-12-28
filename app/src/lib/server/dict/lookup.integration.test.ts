import { eq, inArray } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '$lib/server/db';
import { dictEntries, dictForms } from '$lib/server/db/schema';
import { analyze, type Analysis } from '$lib/server/nlp/client';
import { GET } from '../../../routes/api/word/+server';
import { candidates, resolve } from './lookup';

vi.mock('$lib/server/nlp/client', () => ({ analyze: vi.fn() }));
const service = vi.mocked(analyze);

/** The service's reply for one token of the sentence, as hu_core_news_lg tags it. */
function replies(context: string, word: string, lemma: string, pos: string, feats: Record<string, string>) {
  const start = context.indexOf(word);
  const token = { text: word, lemma, pos, feats, start, end: start + word.length, alpha: true };
  const reply: Analysis = { sentences: [{ text: context, start: 0, end: context.length, tokens: [token] }] };
  service.mockResolvedValueOnce(reply);
}

// Words of the committed 2,000-word sample; holds with the full dictionary too.
describe.skipIf(!process.env.DATABASE_URL)('word look-up', () => {
  beforeEach(() => service.mockReset());

  it('finds házakban as the inessive plural of ház, without the service', async () => {
    const r = await resolve('házakban', 'A házakban laknak.');
    expect(r).toMatchObject({ found: true, certain: true, lemma: 'ház', pos: 'noun', tags: ['inessive', 'pl'] });
    expect(service).not.toHaveBeenCalled();
  });

  it('lists both readings of várnak without a context', async () => {
    const r = await resolve('várnak');
    expect(r).toMatchObject({ found: true, certain: false });
    if (!r.found) return;
    expect(r.candidates.map((c) => `${c.pos} ${c.tags}`)).toEqual(
      expect.arrayContaining(['noun dative,sg', 'verb 3pl,indefinite,present'])
    );
    expect(service).not.toHaveBeenCalled();
  });

  it('chooses by the sentence, both ways, and asks the service once per sentence', async () => {
    const waits = 'Várnak rám.';
    replies(waits, 'Várnak', 'vár', 'VERB', { Definite: 'Ind', Mood: 'Ind', Number: 'Plur', Person: '3', Tense: 'Pres' });
    const tags = ['3pl', 'indefinite', 'present'];
    const verb = { certain: false, chosenByModel: true, source: 'dictionary', pos: 'verb', tags };
    expect(await resolve('Várnak', waits, 0)).toMatchObject(verb);
    expect(await resolve('Várnak', waits, 0)).toMatchObject(verb);
    expect(service).toHaveBeenCalledTimes(1);

    const castle = 'A várnak magas a fala.';
    replies(castle, 'várnak', 'vár', 'NOUN', { Case: 'Gen', Number: 'Sing' });
    const r = await resolve('várnak', castle);
    expect(r).toMatchObject({ certain: false, chosenByModel: true, pos: 'noun', tags: ['dative', 'sg'] });
    if (!r.found) return;
    expect(r.candidates.map((c) => c.pos)).toEqual(['noun', 'verb']);
  });

  it("gives the service's guess when no candidate matches", async () => {
    const context = 'Ez várnak hívják.';
    replies(context, 'várnak', 'várna', 'PROPN', { Case: 'Acc', Number: 'Sing' });
    expect(await resolve('várnak', context)).toMatchObject({
      found: true,
      certain: false,
      source: 'auto',
      lemma: 'várna',
      pos: 'name',
      tags: ['accusative', 'sg'],
      glosses: [],
      entryId: null
    });
  });

  it('keeps the only word of a form when the service gets its lemma wrong', async () => {
    const context = 'Kérjük szépen.';
    replies(context, 'Kérjük', 'kérj', 'VERB', { Mood: 'Imp', Number: 'Plur', Person: '1', Tense: 'Pres' });
    expect(await resolve('Kérjük', context)).toMatchObject({ source: 'dictionary', lemma: 'kér', certain: false });
  });

  it('answers from the dictionary, and tries again later, when the service fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    service.mockRejectedValueOnce(new Error('down'));
    const context = 'Ők várnak.';
    expect(await resolve('várnak', context)).toMatchObject({ found: true, certain: false });
    replies(context, 'várnak', 'vár', 'VERB', { Person: '3', Number: 'Plur' });
    expect(await resolve('várnak', context)).toMatchObject({ certain: false, chosenByModel: true, pos: 'verb' });
    log.mockRestore();
  });

  it('only suggests "and" for meg, and keeps the verbal prefix as another reading', async () => {
    const db = getDb();
    // The sample has `meg` (and) but no prefix entry; the full dictionary has both.
    const gloss = 'back, backwards';
    const word = { lemma: 'meg-', lemmaPlain: 'meg-', pos: 'prefix', glosses: [gloss], glossesText: gloss, sourceUrl: 'x' };
    const added = await db.insert(dictEntries).values(word).onConflictDoNothing().returning();
    try {
      const context = 'Nem értem meg.';
      replies(context, 'meg', 'meg', 'CCONJ', {});
      const r = await resolve('meg', context);
      expect(r).toMatchObject({ certain: false, chosenByModel: true, pos: 'conj' });
      if (!r.found) return;
      expect(r.candidates.map((c) => c.lemma)).toEqual(['meg', 'meg-']);

      // Tagged as a particle, as the model does in this very sentence, the prefix is the suggestion.
      const other = 'Ezt nem értem meg.';
      replies(other, 'meg', 'meg', 'PART', {});
      expect(await resolve('meg', other)).toMatchObject({ certain: false, chosenByModel: true, lemma: 'meg-' });
    } finally {
      for (const e of added) await db.delete(dictEntries).where(eq(dictEntries.id, e.id));
    }
  });

  it('strips the punctuation around a word', async () => {
    expect(await resolve('„házakban”,')).toMatchObject({ certain: true, lemma: 'ház' });
    const context = 'Ők (várnak).';
    replies(context, 'várnak', 'vár', 'VERB', { Person: '3', Number: 'Plur' });
    expect(await resolve('(várnak).', context, 3)).toMatchObject({ chosenByModel: true, pos: 'verb' });
  });

  it('never offers the page of an inflected form as a certain word', async () => {
    const db = getDb();
    const add = async (lemma: string, gloss: string) => {
      const word = { lemma, lemmaPlain: lemma, pos: 'noun', glosses: [gloss], glossesText: gloss, sourceUrl: 'x' };
      return (await db.insert(dictEntries).values(word).returning())[0].id;
    };
    const ids: number[] = [];
    try {
      ids.push(await add('zzfát', 'accusative singular of zzfa'), await add('zzrag', 'Forms the plural of nouns'));
      const form = { form: 'zzfát', formPlain: 'zzfat', entryId: ids[0], tags: ['nominative', 'sg'], rawTags: [] };
      await db.insert(dictForms).values(form);
      const r = await resolve('zzfát');
      expect(r).toMatchObject({ found: true, certain: false, tags: [], formOf: ['zzfa'] });
      // A suffix that describes forms is a word of its own.
      expect(await resolve('zzrag')).toMatchObject({ certain: true });
    } finally {
      await db.delete(dictEntries).where(inArray(dictEntries.id, ids));
    }
  });

  it('ignores accents only as a last resort, and says so', async () => {
    const r = await candidates('hazakban');
    expect(r.accentInsensitive).toBe(true);
    expect(r.candidates.map((c) => c.lemma)).toContain('ház');
    expect((await candidates('Házakban')).accentInsensitive).toBe(false);
  });

  it('does not find an unknown word', async () => {
    expect(await resolve('qqqqq', 'qqqqq')).toEqual({ found: false });
    expect(service).not.toHaveBeenCalled();
  });

  it('flags uncertain forms, skips inflected-form pages and never returns retired words', async () => {
    const db = getDb();
    const add = async (lemma: string, gloss: string) => {
      const word = { lemma, lemmaPlain: lemma, pos: 'noun', glosses: [gloss], glossesText: gloss, sourceUrl: 'x' };
      return (await db.insert(dictEntries).values(word).returning())[0].id;
    };
    const ids: number[] = [];
    try {
      ids.push(await add('zzteszt', 'a'), await add('zztesztek', 'nominative plural of zzteszt'));
      const form = { form: 'zztesztek', formPlain: 'zztesztek', entryId: ids[0], tags: ['pl'] };
      await db.insert(dictForms).values({ ...form, rawTags: ['odd'], uncertain: true });
      expect(await resolve('zztesztek')).toMatchObject({ certain: false, uncertain: true, lemma: 'zzteszt' });
      // Its own dictionary form is a candidate although dict_forms does not list it.
      expect(await resolve('zzteszt')).toMatchObject({ certain: true, tags: [] });
      await db.update(dictEntries).set({ retiredAt: new Date() }).where(eq(dictEntries.id, ids[0]));
      // With the word gone, the form's page is all there is.
      expect((await candidates('zztesztek')).candidates.map((c) => c.lemma)).toEqual(['zztesztek']);
      expect(await candidates('zzteszt')).toEqual({ candidates: [], accentInsensitive: false });
    } finally {
      await db.delete(dictEntries).where(inArray(dictEntries.id, ids));
    }
  });

  it('serves the reply over HTTP and limits each address to 120 a minute', async () => {
    delete process.env.AUTH_RATE_LIMIT;
    const get = async (query: string, address = '10.9.0.1') => {
      const event = { url: new URL(`http://x/api/word?${query}`), getClientAddress: () => address };
      try {
        const res = (await GET(event as never)) as Response;
        return { status: res.status, body: await res.json() };
      } catch (e) {
        return { status: (e as { status: number }).status, body: null };
      }
    };
    const { status, body } = await get(`form=${encodeURIComponent('házakban')}`);
    expect(status).toBe(200);
    expect(body).toMatchObject({ found: true, certain: true, lemma: 'ház', entryPath: '/dictionary/h%C3%A1z' });
    expect(body.glosses.length).toBeLessThanOrEqual(3);
    expect((await get('form=qqqqq')).body).toEqual({ found: false, form: 'qqqqq' });
    for (const bad of ['', 'form=%00', 'form=a&context=%00', 'form=a&context=x%0Ay', `form=a&context=${'a'.repeat(501)}`, 'form=a&offset=-1'])
      expect((await get(bad, '10.9.0.2')).status).toBe(400);

    for (let i = 0; i < 118; i++) await get('form=qqqqq');
    expect((await get('form=qqqqq')).status).toBe(429);
    expect((await get('form=qqqqq', '10.9.0.3')).status).toBe(200);
  });
});
