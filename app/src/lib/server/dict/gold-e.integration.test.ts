import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { candidates } from './lookup';

const gold = readFileSync('src/lib/server/dict/gold-e-forms.tsv', 'utf8')
  .split('\n')
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const [form, lemma, grammaticalCase, division] = l.split('\t');
    return { form, lemma, grammaticalCase, division };
  });

// Words of the committed 2,000-word sample.
describe.skipIf(!process.env.DATABASE_URL)('gold group: -é forms with a case ending', { timeout: 120_000 }, () => {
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
