import { readFileSync } from 'node:fs';
import { inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '$lib/server/db';
import { dictEntries, dictForms } from '$lib/server/db/schema';
import { candidates, resolve } from './lookup';

const gold = readFileSync('src/lib/server/dict/gold-e-forms.tsv', 'utf8')
  .split('\n')
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const [form, lemma, grammaticalCase, division] = l.split('\t');
    return { form, lemma, grammaticalCase, division };
  });

/** Words the sample lacks, with forms as in their tables. The full dictionary has them already. */
const EXTRA: [string, string[]][] = [
  ['est', ['estnek dative,sg', 'esté nonattributive-possessive,possessed-sg,sg']],
  ['szak', ['szaknak dative,sg', 'szaké nonattributive-possessive,possessed-sg,sg']],
  ['szaké', ['szakét accusative,sg']],
  ['sör', ['sörnek dative,sg', 'söré nonattributive-possessive,possessed-sg,sg']],
  ['sörét', ['sörét nominative,sg']]
];

// Words of the committed 2,000-word sample, and EXTRA.
describe.skipIf(!process.env.DATABASE_URL)('gold group: -é forms with a case ending', { timeout: 120_000 }, () => {
  const added: number[] = [];
  beforeAll(async () => {
    for (const [lemma, forms] of EXTRA) {
      const word = { lemma, lemmaPlain: lemma, pos: 'noun', glosses: ['x'], glossesText: 'x', sourceUrl: 'x' };
      const [entry] = await getDb().insert(dictEntries).values(word).onConflictDoNothing().returning();
      if (!entry) continue;
      added.push(entry.id);
      await getDb().insert(dictForms).values(
        forms.map((f) => f.split(' ')).map(([form, tags]) => ({ form, formPlain: form, entryId: entry.id, tags: tags.split(','), rawTags: [] }))
      );
    }
  });
  afterAll(async () => void (added.length && (await getDb().delete(dictEntries).where(inArray(dictEntries.id, added)))));

  it('keeps estét certain, and not the words that are also an -é form of an unlevelled word', async () => {
    expect(await resolve('estét')).toMatchObject({ certain: true, lemma: 'este' });
    for (const [form, listed] of [['szakét', 'szaké'], ['sörét', 'sörét']]) {
      const r = await resolve(form);
      expect(r).toMatchObject({ certain: false, lemma: listed });
      if (!r.found) continue;
      // The listed word first. The full dictionary also has "his or her beer" for sörét.
      expect(r.candidates[0].composed).toBeUndefined();
      expect(r.candidates.slice(1).some((c) => c.composed && c.tags.includes('nonattributive-possessive'))).toBe(true);
    }
  });

  it('divides correctly, refuses correctly, and gets nothing wrong', async () => {
    const count = { divided: 0, refused: 0 };
    const wrong: string[] = [];
    const missed: string[] = [];
    for (const { form, lemma, grammaticalCase, division } of gold) {
      const readings = (await candidates(form)).candidates.filter((c) => c.tags.includes('nonattributive-possessive'));
      const show = `${form} (${division}): ${readings.map((c) => `${c.lemma} ${c.tags} ${c.parts?.map((p) => p.text).join('|')}`).join('; ')}`;
      const divisions = readings.flatMap((c) => (c.parts ? [c.parts.map((p) => p.text).join('|')] : []));
      const found = readings.some((c) => c.lemma === lemma && c.tags.includes(grammaticalCase) && c.composed);
      if (division === 'NONE' ? readings.length : divisions.some((d) => d !== division)) wrong.push(show);
      else if (division === 'NONE') count.refused++;
      else if (!found || (division !== '-' && !divisions.length)) missed.push(show);
      else count[division === '-' ? 'refused' : 'divided']++;
    }
    console.log(`-é gold: ${gold.length} forms, ${count.divided} divided correctly, ${count.refused} refused correctly, ${wrong.length} wrong, ${missed.length} missed`);
    expect(wrong).toEqual([]);
    expect(missed).toEqual([]);
  });
});
