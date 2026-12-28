import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  SELF_HARM,
  blocked,
  misspelt,
  readBlocklists,
  resolveToken,
  select,
  sentenceLevel,
  spellingLevels,
  wellFormed,
  wordsOf
} from '../../../../scripts/dict/build-sentences.mjs';
import { parseSentences } from '../../../../scripts/dict/import-sentences.mjs';
import { SCREENING_FILE, pairKey, parseAnswer, parseScreening, screenedOut, screeningLine } from '../../../../scripts/dict/screen-sentences.mjs';

const lists = readBlocklists('content/wordlists');

describe('example sentence filter', () => {
  it('rejects a sentence with a blocklisted or excluded word, in either language', () => {
    expect(blocked(wordsOf('What the fuck is that?'), lists)).toBe('a word on the blocklist');
    expect(blocked(wordsOf('Te hülye vagy.'), lists)).toBe('a word on excluded.tsv');
    // By its dictionary form, so an inflection needs no line of its own.
    expect(blocked(['meztelenek', 'meztelen'], lists)).toBe('a word on the blocklist');
    expect(blocked(wordsOf('A kutya ugat.'), lists)).toBeNull();
    expect(SELF_HARM.test('He killed himself.')).toBe(true);
    expect(SELF_HARM.test('I want to take my own life.')).toBe(true);
    expect(SELF_HARM.test('I want to die.')).toBe(true);
    expect(SELF_HARM.test('The killer himself came.')).toBe(false);
  });

  it('wants a whole sentence of 3 to 12 words', () => {
    expect(wellFormed('A kutya ugat.')).toBe(true);
    expect(wellFormed('Jó reggelt!')).toBe(false);
    expect(wellFormed('a kutya ugat')).toBe(false);
    expect(wellFormed('Hétkor, azaz 7-kor kelek.')).toBe(false);
    expect(wellFormed(`A ${'nagyon '.repeat(12)}nagy.`)).toBe(false);
  });

  it('suggests a reading only where the service and the dictionary agree', () => {
    const noun = { lemma: 'vár', pos: 'noun', reliable: true };
    const verb = { lemma: 'vár', pos: 'verb', reliable: true };
    const token = { text: 'vár', lemma: 'vár', pos: 'VERB' };
    expect(resolveToken(token, [noun])).toEqual({ lemma: 'vár', pos: 'noun' });
    expect(resolveToken(token, [noun, verb])).toEqual({ lemma: 'vár', pos: 'verb' });
    expect(resolveToken(token, [{ ...noun, reliable: false }])).toBeNull();
    expect(resolveToken({ ...token, pos: 'ADJ' }, [noun, verb])).toBeNull();
    expect(resolveToken(token, [])).toBeNull();
    const a = [
      { lemma: 'a', pos: 'pron', reliable: true },
      { lemma: 'a', pos: 'article', reliable: true }
    ];
    expect(resolveToken({ text: 'A', lemma: 'a', pos: 'DET' }, a)).toMatchObject({ pos: 'article' });
    const meg = [{ lemma: 'meg-', pos: 'prefix', reliable: true }];
    expect(resolveToken({ text: 'meg', lemma: 'meg', pos: 'PART' }, meg)).toBe('prefix');
    const on = [
      { lemma: 'tovább', pos: 'adv', reliable: true },
      { lemma: 'tovább-', pos: 'prefix', reliable: true }
    ];
    expect(resolveToken({ text: 'tovább', lemma: 'tovább', pos: 'ADV' }, on)).toMatchObject({ pos: 'adv' });
  });

  it('drops what the content checks’ spelling rejects', async () => {
    const spell = async (words: string[]) => ({ unknown: words.filter((w) => w === 'kutyya') });
    const pairs = [
      { sourceId: '1', hu: 'A kutya ugat.' },
      { sourceId: '2', hu: 'A kutyya ugat.' }
    ];
    expect([...(await misspelt(pairs, spell))]).toEqual(['2']);
  });

  it('takes the highest level of the words, by spelling, and none if a word has none', () => {
    expect(sentenceLevel(['A1', 'B1', 'A2'])).toBe('B1');
    expect(sentenceLevel(['A1', undefined])).toBeNull();
    const levels = spellingLevels([
      { lemma: 'a', level: 'A1' },
      { lemma: 'a', level: null },
      { lemma: 'vár', level: 'B2' },
      { lemma: 'vár', level: 'A1' }
    ]);
    expect([levels.get('a'), levels.get('vár')]).toEqual(['A1', 'A1']);
  });

  it('gives every word one example before a second, within the limit', () => {
    const s = (id: number, ...words: [string, boolean][]) => ({
      id,
      words: words.map(([lemma, certain]) => ({ lemma, pos: 'noun', certain }))
    });
    const all = [s(1, ['a', true]), s(2, ['a', true]), s(3, ['b', false]), s(4, ['c', false]), s(5, ['c', true])];
    const top = ['a\tnoun', 'b\tnoun', 'c\tnoun'];
    // `b` has no certain sentence, so it gets a suggestion; `c` has one, so never the suggestion.
    expect(select(all, top, { max: 3 }).map((x) => x.id)).toEqual([1, 3, 5]);
    expect(select(all, top).map((x) => x.id)).toEqual([1, 3, 5, 2]);
  });
});

describe('the screening record', () => {
  it('excludes a sentence that any verdict rejects, and reads only whole answer lines', () => {
    const pair = { sourceId: '1', enSourceId: '2', hu: 'A kutya ugat.', en: 'The dog barks.' };
    const record = `# note\n${screeningLine(pair, 'ok')}3\t4\t0123456789abcdef\ttranslation\n`;
    const { verdicts, excluded } = parseScreening(record);
    expect(verdicts.get(pairKey(pair))).toBe('ok');
    expect([...excluded]).toEqual([['3', 'translation']]);
    expect(() => parseScreening('1\t2\tok')).toThrow(/bad line/);
    expect(() => parseScreening('1\t2\t0123456789abcdef\tfine')).toThrow(/bad line/);
    expect([...parseAnswer('1 ok\n2 violence\n3 maybe\n9 ok\nok', 3)]).toEqual([
      [1, 'ok'],
      [2, 'violence']
    ]);
  });
});

describe('a verdict', () => {
  const pair = { sourceId: '1', enSourceId: '2', hu: 'A kutya ugat.', en: 'The dog barks.' };
  const screening = parseScreening(screeningLine(pair, 'ok'));

  it('holds for the texts that were judged, not for their ids', () => {
    expect(screenedOut(pair, screening)).toBeNull();
    for (const edited of [{ ...pair, hu: 'A kutya harap.' }, { ...pair, en: 'The dog bites.' }]) {
      expect(screenedOut(edited, screening)).toMatch(/edited/);
      expect(screenedOut(edited, screening, true)).toBeNull();
    }
  });

  it('rejects a sentence under every translation once one pairing is rejected', () => {
    const rejected = parseScreening(screeningLine(pair, 'ok') + screeningLine({ ...pair, enSourceId: '3' }, 'translation'));
    expect(screenedOut(pair, rejected, true)).toBe('screening: translation');
  });
});

describe('the committed sample', () => {
  const rows = parseSentences(readFileSync('scripts/dict/sample-sentences.jsonl', 'utf8'));

  it('has 500 sentences, each credited in both languages', () => {
    expect(rows).toHaveLength(500);
    for (const row of rows) {
      expect(row.author, row.sourceId).toBeTruthy();
      expect(row.sourceId).toMatch(/^\d+$/);
      expect(row.enAuthor, row.sourceId).toBeTruthy();
      expect(row.enSourceId).toMatch(/^\d+$/);
      expect(['CC BY 2.0 FR', 'CC0 1.0']).toContain(row.licence);
      expect(['CC BY 2.0 FR', 'CC0 1.0']).toContain(row.enLicence);
    }
  });

  it('holds only pairs judged suitable, with their links', () => {
    const { verdicts, excluded } = parseScreening(readFileSync(SCREENING_FILE, 'utf8'));
    for (const row of rows) {
      expect(verdicts.get(pairKey(row)), row.sourceId).toBe('ok');
      expect(excluded.has(row.sourceId), row.sourceId).toBe(false);
      expect(row.sourceUrl).toBe(`https://tatoeba.org/en/sentences/show/${row.sourceId}`);
    }
  });

  it('passes today’s blocklist', () => {
    for (const row of rows) expect(blocked(wordsOf(`${row.hu} ${row.en}`), lists), row.hu).toBeNull();
  });

  it('is refused if a credit is missing', () => {
    for (const author of ['\\N', '\t', '\u00a0', '\u0085']) {
      expect(() => parseSentences(JSON.stringify({ ...rows[0], author }))).toThrow(/author/);
    }
    expect(() => parseSentences('')).toThrow(/nothing was changed/);
  });
});
