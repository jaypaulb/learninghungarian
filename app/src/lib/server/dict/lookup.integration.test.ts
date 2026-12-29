import { eq, inArray } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '#lib/server/db/index.ts';
import { dictEntries, dictForms, dictMeta } from '#lib/server/db/schema.ts';
import { analyze, type Analysis } from '#lib/server/nlp/client.ts';
import { GET } from '../../../routes/api/word/+server';
import { candidates, resolve } from './lookup';
import type { Story } from '#lib/engine/story.ts';
import { readStory } from '../../../../scripts/content-types.mjs';
import { checkStory } from '../../../../scripts/story-check.mjs';
import { storyLists } from '../../../../scripts/story-pass.mjs';

vi.mock('#lib/server/nlp/client.ts', () => ({ analyze: vi.fn() }));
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
      labels: [{ label: 'object marker' }],
      glosses: [],
      entryId: null
    });
    // A guess that would divide (vár|nak): its word is still only a guess.
    const other = 'Ez várnak látszik.';
    replies(other, 'várnak', 'vár', 'ADJ', { Case: 'Dat', Number: 'Sing' });
    const guess = await resolve('várnak', other);
    expect(guess).toMatchObject({ source: 'auto', pos: 'adj', labels: [{ label: 'to, for' }] });
    expect(guess).not.toHaveProperty('parts');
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

  it('finds a possessive with a case ending through its possessive form, but never as certain', async () => {
    const r = await resolve('Könyvemet', 'Könyvemet olvasom.', 0);
    expect(r).toMatchObject({ found: true, certain: false, composed: true, source: 'dictionary', lemma: 'könyv' });
    if (!r.found) return;
    expect(r.tags).toEqual(['accusative', 'poss-1sg', 'sg']);
    expect(r.labels.map((l) => l.label)).toEqual(['my', 'object marker']);
    expect(r.parts?.map((p) => p.text)).toEqual(['Könyv', 'em', 'et']);
    expect(service).not.toHaveBeenCalled();
    // The stem changes: the meaning, and no division.
    const hand = await resolve('kezemben');
    expect(hand).toMatchObject({ composed: true, lemma: 'kéz', labels: [{ label: 'my' }, { label: 'in' }] });
    expect(hand).not.toHaveProperty('parts');
    expect(await resolve('könyvemat')).toEqual({ found: false });
  });

  it("takes the vowel of the ending from the word where the possessive form does not show it", async () => {
    expect(await resolve('kávémban')).toMatchObject({ composed: true, lemma: 'kávé' });
    expect(await resolve('kávémben')).toEqual({ found: false });
  });

  /** Adds words the sample lacks; the full dictionary has them already. `forms`: "form tag,tag". */
  async function ensure(words: { lemma: string; pos: string; gloss: string; forms: string[]; formOf?: string[] }[]) {
    const db = getDb();
    const ids: number[] = [];
    for (const { lemma, pos, gloss, forms, formOf } of words) {
      const word = { lemma, lemmaPlain: lemma, pos, glosses: [gloss], glossesText: gloss, sourceUrl: 'x', formOf };
      const [added] = await db.insert(dictEntries).values(word).onConflictDoNothing().returning();
      if (!added) continue;
      ids.push(added.id);
      const rows = forms.map((f) => f.split(' ')).map(([form, tags]) => ({ form, formPlain: form, entryId: added.id, tags: tags.split(','), rawTags: [] }));
      if (rows.length) await db.insert(dictForms).values(rows);
    }
    return async () => void (ids.length && (await db.delete(dictEntries).where(inArray(dictEntries.id, ids))));
  }

  it('refuses a case ending when nothing shows that the word takes it', async () => {
    const remove = await ensure([
      // As in the source: no case forms at all.
      { lemma: 'aknamező', pos: 'noun', gloss: 'minefield', forms: ['aknamezőm poss-1sg,sg', 'aknamezőim pl,poss-1sg', 'aknamezeim pl,poss-1sg'] },
      { lemma: 'zzté', pos: 'noun', gloss: 'a word', forms: ['zztém poss-1sg,sg'] },
      // The table is wrong: the word takes front endings.
      { lemma: 'keresztelő', pos: 'noun', gloss: 'christening', forms: ['keresztelőnek dative,sg', 'keresztelőja poss-3sg,sg', 'keresztelőm poss-1sg,sg'] }
    ]);
    try {
      const parts = async (form: string) => (await candidates(form)).candidates.map((c) => c.parts?.map((p) => p.text).join('|'));
      expect(await parts('aknamezőimben')).toEqual(['aknamező|im|ben']);
      expect(await parts('aknamezőmnek')).toEqual(['aknamező|m|nek']);
      expect(await parts('keresztelőmben')).toEqual(['keresztelő|m|ben']);
      for (const wrong of ['aknamezőimban', 'aknamezőimnak', 'aknamezeimban', 'aknamezőmra', 'keresztelőjában', 'keresztelőmban', 'zztémban', 'zztémben'])
        expect(await resolve(wrong)).toEqual({ found: false });
      // An ending without a vowel to choose needs no proof.
      expect(await parts('zztémért')).toEqual(['zzté|m|ért']);
    } finally {
      await remove();
    }
  });

  it('puts ordinary listed readings first, then composed ones, then archaic, rare and dialectal ones', async () => {
    const remove = await ensure([
      { lemma: 'halász', pos: 'noun', gloss: 'fisherman', forms: ['halásznak dative,sg', 'halásza poss-3sg,sg'] },
      { lemma: 'halászik', pos: 'verb', gloss: 'to fish', forms: ['halászának 3pl,archaic,indefinite,past'] },
      { lemma: 'zzom', pos: 'noun', gloss: 'x', forms: ['zzomnak dative,sg', 'zzoma poss-3sg,sg'] },
      { lemma: 'zzomik', pos: 'verb', gloss: 'x', forms: ['zzomának 3pl,archaic,indefinite,past'] },
      { lemma: 'zzomána', pos: 'noun', gloss: 'x', forms: ['zzomának pl'] }
    ]);
    try {
      const order = async (form: string) => (await candidates(form)).candidates.map((c) => [c.lemma, c.composed, c.usage]);
      // For a reader of modern text "to his or her fisherman" is likelier than the archaic "they fished".
      const [first, ...others] = await order('halászának');
      expect(first).toEqual(['halász', true, undefined]);
      expect(others).toContainEqual(['halászik', undefined, ['archaic']]);
      expect(others.every(([, composed, usage]) => !composed && usage)).toBe(true);
      expect(await resolve('halászának')).toMatchObject({ certain: false, lemma: 'halász', composed: true });
      expect(await order('zzomának')).toEqual([
        ['zzomána', undefined, undefined],
        ['zzom', true, undefined],
        ['zzomik', undefined, ['archaic']]
      ]);
      // Also without a composed reading, however frequent the word is.
      await getDb().update(dictEntries).set({ freqRank: 1 }).where(eq(dictEntries.lemma, 'zzomik'));
      await getDb().delete(dictEntries).where(eq(dictEntries.lemma, 'zzom'));
      expect((await order('zzomának')).map(([lemma]) => lemma)).toEqual(['zzomána', 'zzomik']);
      await getDb().delete(dictEntries).where(eq(dictEntries.lemma, 'zzomána'));
      expect(await resolve('zzomának')).toMatchObject({ lemma: 'zzomik', usage: ['archaic'] });
    } finally {
      await remove();
    }
  });

  it('drops the page of a comparative that has no table, and keeps one that has', async () => {
    const remove = await ensure([
      { lemma: 'zzég', pos: 'adv', gloss: 'long ago', forms: ['zzégebben comparative'] },
      { lemma: 'zzégebben', pos: 'adv', gloss: 'comparative degree of zzég: earlier, formerly', formOf: ['zzég'], forms: [] },
      { lemma: 'zzobb', pos: 'adj', gloss: 'comparative degree of zzo', forms: ['zzobb nominative,sg', 'zzobbat accusative,sg'] }
    ]);
    try {
      expect(await resolve('zzégebben')).toMatchObject({ certain: true, lemma: 'zzég', tags: ['comparative'] });
      const r = await resolve('zzobbat');
      expect(r).toMatchObject({ certain: true, lemma: 'zzobb' });
      expect(r).not.toHaveProperty('formOf');
    } finally {
      await remove();
    }
  });

  it('asks the service nothing because of readings the dictionary does not list', async () => {
    // állatok + at (animals), or áll + atok + at (your chins, as an object).
    const r = await resolve('állatokat', 'Szereti az állatokat.');
    expect(r).toMatchObject({ found: true, certain: false, chosenByModel: false, lemma: 'állat' });
    if (r.found) expect(r.candidates.map((c) => c.composed)).toEqual([undefined, true]);
    expect(service).not.toHaveBeenCalled();
  });

  it("prefers the explanation to the pages of the form and of its possessive", async () => {
    const db = getDb();
    const add = async (lemma: string, gloss: string, formOf?: string[]) => {
      const word = { lemma, lemmaPlain: lemma, pos: 'noun', glosses: [gloss], glossesText: gloss, sourceUrl: 'x', formOf };
      return (await db.insert(dictEntries).values(word).returning())[0].id;
    };
    const ids: number[] = [];
    try {
      ids.push(await add('zzom', 'a word'));
      ids.push(await add('zzomam', 'first-person singular single-possession possessive of zzom', ['zzom']));
      ids.push(await add('zzomamban', 'inessive of zzomam', ['zzomam']));
      await db
        .insert(dictForms)
        .values({ form: 'zzomam', formPlain: 'zzomam', entryId: ids[0], tags: ['poss-1sg', 'sg'], rawTags: [] });
      const r = await resolve('zzomamban');
      if (!r.found) throw new Error('not found');
      expect(r.candidates.map((c) => `${c.lemma} ${c.parts?.map((p) => p.text).join('|')}`)).toEqual(['zzom zzom|am|ban']);
    } finally {
      await db.delete(dictEntries).where(inArray(dictEntries.id, ids));
    }
  });

  it('is not certain of a word that is also a possessive with a case ending', async () => {
    // As szemét: "garbage", and "his or her eye" as an object (szem is not in the sample).
    const db = getDb();
    const word = (lemma: string) => ({ lemma, lemmaPlain: lemma, pos: 'noun', glosses: ['x'], glossesText: 'x', sourceUrl: 'x' });
    const added = await db.insert(dictEntries).values([word('zzemét'), word('zzem')]).returning();
    try {
      const entryId = added.find((e) => e.lemma === 'zzem')!.id;
      await db.insert(dictForms).values({ form: 'zzeme', formPlain: 'zzeme', entryId, tags: ['poss-3sg', 'sg'], rawTags: [] });
      const r = await resolve('zzemét');
      expect(r).toMatchObject({ found: true, certain: false, lemma: 'zzemét' });
      if (!r.found) return;
      expect(r.candidates.map((c) => `${c.lemma} ${c.composed} ${c.parts?.map((p) => p.text).join('|')}`)).toEqual([
        'zzemét undefined undefined',
        'zzem true zzem|é|t'
      ]);
    } finally {
      await db.delete(dictEntries).where(inArray(dictEntries.id, added.map((e) => e.id)));
    }
  });

  it('explains every reading, and divides only a reliable one', async () => {
    const r = await resolve('várnak');
    if (!r.found) throw new Error('not found');
    expect(r.candidates.map((c) => c.labels.map((l) => l.label).join(' + ')).sort()).toEqual(['now + they', 'to, for']);
    expect(r.candidates.every((c) => c.parts?.map((p) => p.text).join('|') === 'vár|nak')).toBe(true);
    // Not the dictionary's spelling: explained, not divided.
    const loose = await resolve('hazakban');
    expect(loose).toMatchObject({ accentInsensitive: true, labels: [{ label: 'plural' }, { label: 'in' }] });
    expect(loose).not.toHaveProperty('parts');
  });

  it('strips the punctuation around a word', async () => {
    expect(await resolve('„házakban”,')).toMatchObject({ certain: true, lemma: 'ház' });
    const context = 'Ők (várnak).';
    replies(context, 'várnak', 'vár', 'VERB', { Person: '3', Number: 'Plur' });
    expect(await resolve('(várnak).', context, 3)).toMatchObject({ chosenByModel: true, pos: 'verb' });
  });

  it('never offers the page of an inflected form as a certain word', async () => {
    const db = getDb();
    const add = async (lemma: string, gloss: string, formOf?: string[]) => {
      const word = { lemma, lemmaPlain: lemma, pos: 'noun', glosses: [gloss], glossesText: gloss, sourceUrl: 'x', formOf };
      return (await db.insert(dictEntries).values(word).returning())[0].id;
    };
    const ids: number[] = [];
    try {
      ids.push(await add('zzfát', 'accusative singular of zzfa', ['zzfa']), await add('zzrag', 'Forms the plural of nouns'));
      const form = { form: 'zzfát', formPlain: 'zzfat', entryId: ids[0], tags: ['nominative', 'sg'], rawTags: [] };
      await db.insert(dictForms).values(form);
      const r = await resolve('zzfát');
      expect(r).toMatchObject({ found: true, certain: false, tags: [], formOf: ['zzfa'] });
      expect((await candidates('zzfát')).candidates).toMatchObject([{ formOf: ['zzfa'] }]);
      // Another word spelled like the target, of another kind, does not explain the page.
      ids.push((await db.insert(dictEntries).values({ lemma: 'zzfa', lemmaPlain: 'zzfa', pos: 'verb', glosses: ['x'], glossesText: 'x', sourceUrl: 'x' }).returning())[0].id);
      await db.insert(dictForms).values({ form: 'zzfát', formPlain: 'zzfat', entryId: ids[2], tags: ['past'], rawTags: [] });
      expect((await candidates('zzfát')).candidates.map((c) => `${c.lemma} ${c.pos}`)).toEqual(['zzfa verb', 'zzfát noun']);
      // A word without the marker is a word, whatever its meaning says.
      expect(await resolve('zzrag')).toMatchObject({ certain: true });
    } finally {
      await db.delete(dictEntries).where(inArray(dictEntries.id, ids));
    }
  });

  it('resolves a kept page to its headword through the stored marker, not its meaning', async () => {
    const remove = await ensure([
      { lemma: 'zzkar', pos: 'noun', gloss: 'faculty', forms: ['zzkara poss-3sg,sg'] },
      { lemma: 'zzkara', pos: 'noun', gloss: 'x', formOf: ['zzkar'], forms: ['zzkara nominative,sg', 'zzkarát accusative,sg'] }
    ]);
    try {
      expect(await resolve('zzkara')).toMatchObject({ certain: true, lemma: 'zzkar', tags: ['poss-3sg', 'sg'] });
      // Only the page has this spelling: shown as a form, never as a word.
      expect(await resolve('zzkarát')).toMatchObject({ certain: false, composed: true, lemma: 'zzkar' });
    } finally {
      await remove();
    }
  });

  it('lists the possessive reading before the -é one, and takes the -é vowel from the word only', async () => {
    const r = await resolve('könyvét');
    if (!r.found) throw new Error('not found');
    expect(r.certain).toBe(false);
    const readings = r.candidates.map((c) => c.parts?.map((p) => p.text).join('|') + ' ' + c.tags.includes('poss-3sg'));
    expect(readings).toEqual(['könyv|é|t true', 'könyv|é|t false']);
    const remove = await ensure([{ lemma: 'zzház', pos: 'noun', gloss: 'x', forms: ['zzházé nonattributive-possessive,possessed-sg,sg'] }]);
    try {
      // The table has no -nak/-nek form, so nothing proves -ban.
      expect(await resolve('zzházéban')).toEqual({ found: false });
    } finally {
      await remove();
    }
  });

  it('works out -kor on a word, never as certain, and leaves a word that ends in kor alone', async () => {
    const remove = await ensure([
      { lemma: 'tíz', pos: 'num', gloss: 'ten', forms: ['tíz nominative,sg'] },
      { lemma: 'hat', pos: 'num', gloss: 'six', forms: ['hat nominative,sg'] },
      { lemma: 'fél', pos: 'num', gloss: 'half', forms: ['fél nominative,sg'] },
      { lemma: 'karácsony', pos: 'noun', gloss: 'Christmas', forms: ['karácsony nominative,sg'] },
      { lemma: 'bokor', pos: 'noun', gloss: 'bush', forms: ['bokor nominative,sg'] },
      { lemma: 'ilyen', pos: 'pron', gloss: 'such', forms: [] },
      { lemma: 'ilyenkor', pos: 'adv', gloss: 'at such times', forms: [] },
      // Both a word of its own and a numeral with -kor: the dictionary lists the two, so neither is composed.
      { lemma: 'egy', pos: 'num', gloss: 'one', forms: ['egy nominative,sg'] },
      { lemma: 'egykor', pos: 'adv', gloss: 'formerly', forms: [] }
    ]);
    try {
      for (const [form, lemma] of [['tízkor', 'tíz'], ['Hatkor', 'hat'], ['karácsonykor', 'karácsony']]) {
        const r = await resolve(form);
        expect(r, form).toMatchObject({ found: true, certain: false, composed: true, lemma, tags: ['sg', 'temporal'] });
        if (r.found) expect(r.candidates).toHaveLength(1);
        if (r.found) expect(r.parts?.map((p) => p.text.toLowerCase())).toEqual([lemma, 'kor']);
      }
      // A time in digits reads as the numeral does.
      for (const [form, stem] of [['10-kor', '10-'], ['10:00-kor', '10:00-']]) {
        expect(await resolve(form), form).toMatchObject({
          certain: false,
          composed: true,
          lemma: 'tíz',
          tags: ['sg', 'temporal'],
          parts: [{ text: stem }, { text: 'kor', label: 'at (a time)' }]
        });
      }
      expect(await resolve('10:30-kor')).toEqual({ found: false });

      for (const word of ['bokor', 'ilyenkor', 'egykor']) {
        const r = await candidates(word);
        expect(r.candidates.some((c) => c.composed || c.tags.includes('temporal')), word).toBe(false);
        expect(r.candidates.map((c) => c.lemma)).toContain(word);
      }

      const words: [string, string, string][] = [
        ['Fél', 'half', 'fél'],
        ['hatkor', 'at six', 'hat'],
        ['10-kor', 'at ten', 'tíz'],
        ['karácsonykor', 'at Christmas', 'karácsony']
      ];
      const hu = `${words.map(([t]) => t).join(' ')}.`;
      const story = {
        ...readStory('content/stories/A1/smoke-test.yaml'),
        id: 'story-kor',
        newWords: ['karácsony'],
        newGrammar: [] as string[],
        sentences: [{ id: 's1', hu, en: 'x', speaker: null, tokens: words.map(([t, g, lemma]) => ({ t, g, lemma })) }]
      } as Story;
      const analyze = async () => ({ sentences: [] });
      const graded = await checkStory({ ...story, level: 'A2' }, storyLists(), candidates, analyze);
      expect(graded).toMatchObject({ errors: [], known: 4, total: 4, byAuthor: [] });
      // No lesson of A1 has -kor, so an A1 story declares it.
      const at1 = await checkStory(story, storyLists(), candidates, analyze);
      expect(at1.errors.map((e) => e.message)).toEqual(Array(3).fill(expect.stringContaining('uses temporal (A2, a2-transport-travel)')));
      expect((await checkStory({ ...story, newGrammar: ['temporal'] }, storyLists(), candidates, analyze)).errors).toEqual([]);
    } finally {
      await remove();
    }
  });

  it('calls nothing certain while the dictionary is from an older import', async () => {
    const remove = await ensure([{ lemma: 'zzrégi', pos: 'noun', gloss: 'x', forms: ['zzréginek dative,sg'] }]);
    const meta = eq(dictMeta.source, 'wiktionary-hu');
    const [{ revision }] = await getDb().select().from(dictMeta).where(meta);
    try {
      // As between the deploy and the re-import: no form_of markers, so a form's page passes for a word.
      await getDb().update(dictMeta).set({ revision: 'v4 sha256:x' }).where(meta);
      expect(await resolve('zzrégi')).toMatchObject({ found: true, certain: false });
    } finally {
      await getDb().update(dictMeta).set({ revision }).where(meta);
      await remove();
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
    const add = async (lemma: string, formOf?: string[]) => {
      const word = { lemma, lemmaPlain: lemma, pos: 'noun', glosses: ['x'], glossesText: 'x', sourceUrl: 'x', formOf };
      return (await db.insert(dictEntries).values(word).returning())[0].id;
    };
    const ids: number[] = [];
    try {
      ids.push(await add('zzteszt'), await add('zztesztek', ['zzteszt']));
      const form = { form: 'zztesztek', formPlain: 'zztesztek', entryId: ids[0], tags: ['pl'] };
      await db.insert(dictForms).values({ ...form, rawTags: ['odd'], uncertain: true });
      const doubtful = await resolve('zztesztek');
      expect(doubtful).toMatchObject({ certain: false, uncertain: true, lemma: 'zzteszt', labels: [{ label: 'plural' }] });
      expect(doubtful).not.toHaveProperty('parts');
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

  it('allows 30 new sentence analyses per address, then still serves cached look-ups', async () => {
    delete process.env.AUTH_RATE_LIMIT;
    const get = (n: number) => {
      const url = new URL('http://x/api/word');
      url.searchParams.set('form', 'várnak');
      url.searchParams.set('context', `${n} várnak`);
      return GET({ url, getClientAddress: () => 'analysis', locals: { user: null } } as never);
    };
    for (let n = 0; n < 30; n++) {
      replies(`${n} várnak`, 'várnak', 'vár', 'NOUN', {});
      expect((await get(n)).status).toBe(200);
    }
    await expect(get(30)).rejects.toMatchObject({ status: 429 });
    expect((await get(0)).status).toBe(200);
    expect(service).toHaveBeenCalledTimes(30);
  });

  it('serves the reply over HTTP and limits each address to 120 a minute', async () => {
    delete process.env.AUTH_RATE_LIMIT;
    const get = async (query: string, address = '10.9.0.1') => {
      const event = { url: new URL(`http://x/api/word?${query}`), getClientAddress: () => address, locals: { user: null } };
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
    expect(body.labels.map((l: { label: string }) => l.label)).toEqual(['plural', 'in']);
    expect(body.parts.map((p: { text: string }) => p.text)).toEqual(['ház', 'ak', 'ban']);
    expect(body.glosses.length).toBeLessThanOrEqual(3);
    expect((await get('form=qqqqq')).body).toEqual({ found: false, form: 'qqqqq' });
    for (const bad of ['', 'form=%00', 'form=a&context=%00', 'form=a&context=x%0Ay', `form=a&context=${'a'.repeat(501)}`, 'form=a&offset=-1'])
      expect((await get(bad, '10.9.0.2')).status).toBe(400);

    for (let i = 0; i < 118; i++) await get('form=qqqqq');
    expect((await get('form=qqqqq')).status).toBe(429);
    expect((await get('form=qqqqq', '10.9.0.3')).status).toBe(200);
  });
});
