import { eq, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { dictEntries, dictForms, exercises, exerciseSrsItems, grammarTopics, lessons, modules, sentenceLemmas, sentences, srsItems } from '#lib/server/db/schema.ts';
import { stripDiacritics } from '#lib/engine/validate.ts';
import { sitemap } from '#lib/server/seo/sitemap.ts';
import '#lib/server/seo/sources/dictionary.ts';
import { GET } from '../../../routes/api/dictionary/+server';
import { candidates, resolve } from './lookup';
import { wordSections } from './page';
import { MAX_QUERY, search, starterWords } from './search';

vi.mock('#lib/features.ts', () => ({ isSwitchedOff: () => false }));

// A dictionary of a few words, so that ranks, order and counts are known.
describe.skipIf(!process.env.DATABASE_URL)('dictionary search and pages', { timeout: 30_000 }, () => {
  useOwnDatabase('dictionary');
  const plain = (s: string) => stripDiacritics(s.toLowerCase());
  const ids: Record<string, number> = {};

  beforeAll(async () => {
    const db = getDb();
    const add = async (lemma: string, pos: string, gloss: string, freqRank: number | null, level: string | null, more: Partial<typeof dictEntries.$inferInsert> = {}) => {
      const [e] = await db
        .insert(dictEntries)
        .values({ lemma, lemmaPlain: plain(lemma), pos, glosses: [gloss], glossesText: gloss, sourceUrl: 'x', freqRank, level, ...more })
        .returning();
      ids[`${lemma} ${pos}`] = e.id;
      return e.id;
    };
    const form = (entryId: number, form: string, tags: string[], uncertain = false, otherWord = false) =>
      db.insert(dictForms).values({ form, formPlain: plain(form), entryId, tags, rawTags: [], uncertain, otherWord });

    const haz = await add('ház', 'noun', 'house', 200, 'A1');
    await form(haz, 'ház', ['nominative', 'sg']);
    await form(haz, 'házakban', ['inessive', 'pl']);
    await form(haz, 'hazza', ['translative', 'sg'], true);
    await add('haza', 'adv', 'home, homewards', 100, 'A1');
    await add('hazudik', 'verb', 'to lie', 900, 'A2');
    await add('hazafi', 'noun', 'patriot', null, null);
    await add('háztartás', 'noun', 'household; keeping house', 2500, 'B1');
    await add('épület', 'noun', 'building, house', 1200, 'A2');
    await add('hazug', 'adj', 'retired', 5, 'A1', { retiredAt: new Date() });
    await add('házam', 'noun', 'my house', 7, 'A1', { formOf: ['ház'] });
    await add('100%', 'noun', 'a sign', null, null);
    await add('vár', 'noun', 'castle', 3000, 'B2');
    await add('vár', 'verb', 'to wait', 150, 'A1');
    await add('megy', 'verb', 'to go', 50, null);
    await add('menni', 'verb', 'infinitive of megy', null, null, { formOf: ['megy'] });
    await add('mennem', 'verb', 'first-person singular of menni', null, null, { formOf: ['menni'] });
    await add('menő', 'verb', 'present participle of megy or menik', null, null, { formOf: ['megy', 'menik'] });
    await add('mert', 'verb', 'past participle of mer', null, null, { formOf: ['mer'] });
    await add('alma', 'noun', 'apple', 800, 'A1');
    await form(await add('álom', 'noun', 'dream', 700, 'A2'), 'álma', ['poss-3sg', 'sg']);
    await form(await add('kurva', 'noun', 'whore', 1, null), 'kurvák', ['nominative', 'pl']);
    await add('kurta', 'adj', 'short', 6000, null);
    // Two words in one entry each: word and the note sol, wind and edge.
    const szo = await add('szó', 'noun', 'word', 7000, null);
    await form(szo, 'szavak', ['nominative', 'pl']);
    await form(szo, 'szók', ['nominative', 'pl'], false, true);
    await form(szo, 'szók', ['nominative', 'pl', 'rare']);
    const szel = await add('szél', 'noun', 'wind', 7001, null);
    await form(szel, 'szelek', ['nominative', 'pl']);
    await form(szel, 'szélek', ['nominative', 'pl'], false, true);
    // One spelling, a form of the common word in one cell and of the other in another.
    await form(szel, 'szélet', ['accusative', 'sg'], false, true);
    await form(szel, 'szélet', ['nominative', 'poss-1sg']);
    await add('szar', 'noun', 'shit', 2, null);
    await add('szár', 'noun', 'stem', 6100, null);
    for (let i = 0; i < 12; i++) await add(`dog${'abcdefghijkl'[i]}`, 'noun', 'something', 4000 + i, null);
    for (let i = 0; i < 12; i++) await add(`kutya${'abcdefghijkl'[i]}`, 'noun', 'a dog', 5000 + i, null);
  });

  const found = async (q: string, limit?: number) => (await search(q, limit)).map((r) => `${r.match} ${r.lemma}`);

  it('puts the word before those that start with it, by rank, and those with it in their meaning last', async () => {
    const exact = ['word ház', 'prefix haza', 'prefix hazudik', 'prefix háztartás', 'prefix hazafi'];
    expect(await found('ház')).toEqual(exact);
    expect(await found('haz')).toEqual(exact);
    expect(await found(' HÁZ ')).toEqual(exact);
    expect(await found('ha\u0301z')).toEqual(exact);
    expect(await found('house')).toEqual(['meaning ház', 'meaning épület', 'meaning háztartás']);
  });

  it('says which word a form belongs to, in the spelling of the dictionary', async () => {
    for (const q of ['házakban', 'hazakban']) {
      const [first] = await search(q);
      expect(first).toMatchObject({ match: 'form', lemma: 'ház', form: { spelling: 'házakban', of: 'ház', doubtful: false } });
    }
    expect((await search('hazza'))[0]).toMatchObject({ match: 'form', form: { of: 'ház', doubtful: true } });
  });

  it('says that a form is of another word spelled the same, and whether this one has it too', async () => {
    const form = async (q: string) => (await search(q)).filter((r) => r.match === 'form').map((r) => [r.lemma, r.form!.otherWord, r.form!.usage]);
    expect(await form('szavak')).toEqual([['szó', false, []]]);
    expect(await form('szók')).toEqual([['szó', true, ['rare']]]);
    expect(await form('szélek')).toEqual([['szél', true, []]]);
    expect(await form('szélet')).toEqual([['szél', false, []]]);
    expect((await resolve('szók')).found && (await candidates('szók')).candidates.map((c) => [c.otherWord, c.usage])).toEqual([[true, undefined], [undefined, ['rare']]]);
    expect(await resolve('szélek')).toMatchObject({ lemma: 'szél', otherWord: true });
  });

  it('finds only words of the part of speech asked for, up to the limit', async () => {
    const verbs = async (q: string, limit?: number) => (await search(q, limit, 'verb')).map((r) => `${r.match} ${r.lemma} ${r.pos}`);
    expect(await verbs('vár')).toEqual(['word vár verb']);
    expect(await verbs('haz')).toEqual(['prefix hazudik verb']);
    expect(await verbs('haz', 1)).toEqual(['prefix hazudik verb']);
    expect(await verbs('wait')).toEqual(['meaning vár verb']);
    expect(await verbs('házakban')).toEqual([]);
    expect(await verbs('')).toEqual([]);
  });

  it('leads from the page of a verb form to the verb, once, and leaves it out where the verb is missing', async () => {
    const verbs = async (q: string) => (await search(q, 20, 'verb')).filter((r) => r.match === 'form');
    for (const q of ['menni', 'mennem', 'menő', 'meno']) {
      const spelling = q === 'meno' ? 'menő' : q;
      expect(await verbs(q), q).toEqual([expect.objectContaining({ entryId: ids['megy verb'], lemma: 'megy', glosses: ['to go'], form: { spelling, of: 'megy', doubtful: false, usage: [], otherWord: false } })]);
    }
    expect(await search('mert', 20, 'verb')).toEqual([]);
    // The dictionary's own search still finds the page of the form.
    expect(await found('mennem')).toEqual(['form mennem']);
  });

  it('never finds a retired word or offers the page of a form as a word', async () => {
    const all = [...(await found('hazug')), ...(await found('ha')), ...(await found('house'))];
    expect(all.filter((r) => /hazug|házam/.test(r))).toEqual([]);
    expect((await starterWords()).map((w) => w.lemma)).toEqual(['haza', 'vár', 'ház', 'alma']);
  });

  it('keeps room for English meanings beside many Hungarian words, within the limit', async () => {
    const results = await search('dog', 10);
    expect(results.map((r) => r.match)).toEqual([...Array(5).fill('prefix'), ...Array(5).fill('meaning')]);
    expect(new Set((await search('dog', 1000)).map((r) => r.entryId)).size).toBe(24);
  });

  it('finds forms with their accents missing also where the query is a word as it stands', async () => {
    const results = await search('alma');
    expect(results.map((r) => `${r.match} ${r.lemma}`)).toEqual(['word alma', 'form álom']);
    expect(results[1].form).toMatchObject({ spelling: 'álma', of: 'álom' });
    expect(await found('álma')).toEqual(['form álom', 'word alma']);
  });

  it('fills the list to the limit when a word is in both groups', async () => {
    for (let limit = 1; limit <= 24; limit++) expect(await search('dog', limit), `limit ${limit}`).toHaveLength(limit);
    const db = getDb();
    // Every word that starts with dog now means dog too.
    const both = sql`lemma like 'dog%'`;
    await db.update(dictEntries).set({ glossesText: 'a dog' }).where(both);
    try {
      for (let limit = 1; limit <= 24; limit++) {
        const ids = (await search('dog', limit)).map((r) => r.entryId);
        expect(new Set(ids).size, `limit ${limit}`).toBe(limit);
      }
    } finally {
      await db.update(dictEntries).set({ glossesText: 'something' }).where(both);
    }
  });

  it('finds a word of the exclusion list when it is typed, and never offers it', async () => {
    expect((await found('kurva'))[0]).toBe('word kurva');
    expect((await found('KURVA'))[0]).toBe('word kurva');
    expect(await wordSections('kurva')).toHaveLength(1);
    expect(await found('kur')).toEqual(['prefix kurta']);
    expect(await found('whore')).toEqual([]);
    expect(await found('szar')).toEqual(['word szar', 'word szár']);
    expect(await found('szár')).toEqual(['word szár']);
    // Even if it had a level by mistake.
    const kurva = eq(dictEntries.lemma, 'kurva');
    await getDb().update(dictEntries).set({ level: 'A1' }).where(kurva);
    expect((await starterWords()).map((w) => w.lemma)).not.toContain('kurva');
    await getDb().update(dictEntries).set({ level: null }).where(kurva);
  });

  it('finds nothing for an empty, blank, too long or broken query, and takes % and _ as they are', async () => {
    for (const q of ['', '  ', 'x'.repeat(MAX_QUERY + 1), 'ház\u0000']) expect(await search(q)).toEqual([]);
    expect(await found('%')).toEqual([]);
    expect(await found('h_z')).toEqual([]);
    expect(await found('100%')).toEqual(['word 100%']);
  });

  it('answers the endpoint, and refuses a query that is too long', async () => {
    const get = (q: string, more = {}) =>
      GET({ url: new URL(`http://x/api/dictionary?${new URLSearchParams({ q, ...more })}`), getClientAddress: () => '1.2.3.4' } as never);
    expect((await (await get('haz')).json()).results[0]).toMatchObject({ lemma: 'ház', glosses: ['house'], level: 'A1' });
    expect(await (await get('')).json()).toEqual({ results: [] });
    await expect(get('x'.repeat(MAX_QUERY + 1))).rejects.toMatchObject({ status: 400 });
    expect((await (await get('vár', { pos: 'verb' })).json()).results.map((r: { pos: string }) => r.pos)).toEqual(['verb']);
    await expect(get('vár', { pos: 'noun' })).rejects.toMatchObject({ status: 400 });
  });

  it('gives a page a section for each part of speech, with examples, lessons and grammar of its own', async () => {
    const db = getDb();
    await db.insert(modules).values({ id: 'm', tier: 'A1', title: 'M', position: 1 } as never);
    const lesson = (id: string, status: string, position: number) =>
      db.insert(lessons).values({ id, moduleId: 'm', title: id, status, position, objectives: [], contentVersion: 1, contentHash: 'x', sources: [], provenance: {} } as never);
    await lesson('waiting', 'reviewed', 1);
    await lesson('draft', 'draft', 2);
    const card = async (id: string, payload: object, lessonId: string, entryId: number | null) => {
      await db.insert(srsItems).values({ id, kind: 'vocab', payload, entryId });
      await db.insert(exercises).values({ id: `${id}-ex`, lessonId, type: 'mcq', position: 1, payload: {}, skillTags: [] } as never);
      await db.insert(exerciseSrsItems).values({ exerciseId: `${id}-ex`, srsItemId: id });
    };
    await card('vocab:var', { front: 'vár', back: 'to wait (for)' }, 'waiting', null);
    await card('vocab:haz', { front: 'ház', back: 'house' }, 'waiting', ids['ház noun']);
    await card('vocab:haz2', { front: 'ház', back: 'house' }, 'draft', ids['ház noun']);
    const table = { type: 'table', payload: { headers: ['Word', 'In'], forms: { lemma: 0, pos: 'noun', columns: {} }, rows: [['ház', 'házban'], ['vár', 'várban']] } };
    const topic = { summary: 's', level: 'A1', skill: 's', status: 'reviewed', lessons: [], related: [], blocks: [{ type: 'prose', payload: { text: 'x' } }, table], sources: [], contentVersion: 1, contentHash: 'x' } as const;
    await db.insert(grammarTopics).values([{ ...topic, id: 'in', title: 'In' }, { ...topic, id: 'old', title: 'Old', retired: true }] as never);
    const credit = { source: 'tatoeba', author: 'a', licence: 'CC0 1.0', licenceUrl: 'l', enSourceId: '9', enAuthor: 'b', enLicence: 'CC0 1.0', enLicenceUrl: 'l', level: 'A1' };
    const [sure, guess] = await db.insert(sentences).values([{ ...credit, hu: 'Itt egy ház.', en: 'x', sourceId: '1' }, { ...credit, hu: 'Ház.', en: 'x', sourceId: '2' }]).returning();
    await db.insert(sentenceLemmas).values([
      { sentenceId: sure.id, entryId: ids['ház noun'], certain: true },
      { sentenceId: guess.id, entryId: ids['ház noun'], certain: false },
      { sentenceId: guess.id, entryId: ids['vár noun'], certain: false }
    ]);

    const [verb, castle] = await wordSections('vár');
    expect(verb).toMatchObject({ pos: 'verb', lessons: [{ id: 'waiting', title: 'waiting' }], grammar: [], examples: [], indexable: true });
    expect(castle).toMatchObject({ pos: 'noun', lessons: [], grammar: [{ id: 'in', title: 'In' }] });
    // Suggested sentences only where there is no certain one.
    expect(castle.examples).toMatchObject([{ hu: 'Ház.', certain: false }]);
    const [house] = await wordSections('ház');
    // The dictionary's own three rows for ház: two forms, and a doubtful one that is not shown.
    expect(house.tables.map((t) => t.caption)).toEqual(['Cases', 'With an owner: my, your, …']);
    expect(house.tables[0].rows.flatMap((r) => r.cells.flat())).toEqual([{ form: 'ház' }, { form: 'házakban' }]);
    expect(verb.tables).toEqual([]);
    expect(house.lessons).toEqual([{ id: 'waiting', title: 'waiting' }]);
    expect(house.examples).toMatchObject([{ hu: 'Itt egy ház.', certain: true, author: 'a', enAuthor: 'b' }]);
  });

  it('has no page for a retired or unknown word, and keeps words without a level from search engines', async () => {
    for (const word of ['hazug', 'Ház', 'nincs', 'a\u0000']) expect(await wordSections(word)).toEqual([]);
    expect((await wordSections('hazafi'))[0].indexable).toBe(false);
    expect((await wordSections('házam'))[0]).toMatchObject({ indexable: false, formOf: ['ház'] });
    const xml = (await sitemap('https://example.com', 'dictionary'))!;
    const paths = [...xml.matchAll(/<loc>https:\/\/example.com(.*?)<\/loc>/g)].map((m) => decodeURIComponent(m[1]));
    expect(paths.sort()).toEqual(['/dictionary', '/dictionary/alma', '/dictionary/haza', '/dictionary/hazudik', '/dictionary/ház', '/dictionary/háztartás', '/dictionary/vár', '/dictionary/álom', '/dictionary/épület']);
    // One address a page: no slice is empty before the count says so.
    for (let page = 1; page <= 9; page++) expect((await sitemap('https://example.com', 'dictionary', page, 1))!.match(/<loc>/g), `page ${page}`).toHaveLength(1);
    expect(await sitemap('https://example.com', 'dictionary', 10, 1)).toBeNull();
  });
});
