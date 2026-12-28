import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { explainTags } from './labels';
import { cutCase, explain, splitForm } from './suffixes';
import { CANONICAL_TAGS } from './tags';

const gold = readFileSync('src/lib/engine/morph/explain.gold.tsv', 'utf8')
  .split('\n')
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const [form, lemma, pos, tags, division] = l.split('\t');
    return { form, lemma, pos, tags: tags.split(','), division };
  });
type Item = (typeof gold)[number];

const written = ({ form, lemma, pos, tags }: Item) =>
  splitForm(form, lemma, pos, tags)?.map((p) => p.text).join('|') ?? 'NONE';

function measure(items: Item[]) {
  const wrong = items.filter((i) => written(i) !== 'NONE' && written(i) !== i.division);
  const missed = items.filter((i) => written(i) === 'NONE' && i.division !== 'NONE');
  const refused = items.filter((i) => written(i) === 'NONE' && i.division === 'NONE').length;
  return { divided: items.length - wrong.length - missed.length - refused, refused, wrong, missed };
}

describe('the gold set', () => {
  const owned = (i: Item) => i.pos === 'noun' && i.tags.length === 3 && i.tags.some((t) => t.startsWith('poss-'));
  const verb = (i: Item) => i.pos === 'verb';
  const noun = (i: Item) => i.pos === 'noun';
  const groups: [string, Item[]][] = [
    ['all', gold],
    ['nouns', gold.filter((i) => noun(i) && !owned(i))],
    ['nouns with an owner and a case ending', gold.filter(owned)],
    ['verbs', gold.filter(verb)],
    ['adjectives and others', gold.filter((i) => !verb(i) && !noun(i))]
  ];

  it('is large enough, and every division spells its form', () => {
    expect(gold.length).toBeGreaterThanOrEqual(300);
    expect(gold.filter(noun).length).toBeGreaterThanOrEqual(180);
    expect(gold.filter(verb).length).toBeGreaterThanOrEqual(100);
    expect(gold.filter((i) => i.division === 'NONE').length).toBeGreaterThanOrEqual(60);
    for (const i of gold) if (i.division !== 'NONE') expect(i.division.replaceAll('|', '')).toBe(i.form);
  });

  // The bar: nothing wrong, and at least 90% of what can be divided is divided.
  it.each(groups)('%s', (name, items) => {
    const { divided, refused, wrong, missed } = measure(items);
    const show = (i: Item) => `${i.form} ${i.tags} is ${i.division}, got ${written(i)}`;
    console.log(`${name}: ${divided} divided, ${refused} rightly refused, ${wrong.length} wrong, ${missed.length} missed`);
    if (missed.length) console.log(missed.map(show).join('\n'));
    expect(wrong.map(show)).toEqual([]);
    expect(divided / (divided + missed.length)).toBeGreaterThanOrEqual(0.9);
  });
});

describe('explainTags', () => {
  const labels = (pos: string, ...tags: string[]) => explainTags(pos, tags).map((l) => l.label);

  it.each(CANONICAL_TAGS)('has a label and an explanation for %s', (tag) => {
    const [label, ...more] = explainTags('noun', [tag]);
    expect(more).toEqual([]);
    expect(label.tags).toEqual([tag]);
    expect(label.label).toBeTruthy();
    expect(label.explanation).toMatch(/\.$/);
  });

  it('follows the order of the endings', () => {
    expect(labels('noun', 'inessive', 'pl')).toEqual(['plural', 'in']);
    expect(labels('noun', 'accusative', 'poss-1sg', 'sg')).toEqual(['my', 'object marker']);
    expect(labels('noun', 'accusative', 'pl', 'poss-1sg')).toEqual(['plural', 'my', 'object marker']);
    expect(labels('verb', '1sg', 'definite', 'past')).toEqual(['past', 'I … it']);
    expect(labels('verb', '1sg', 'conditional', 'indefinite', 'potential', 'present')).toEqual(['can, may', 'would', 'I']);
    expect(labels('verb', '1sg', 'object-2nd', 'present')).toEqual(['now', 'I … you']);
  });

  it('reads a personal ending and an owner by the kind of word', () => {
    expect(labels('pron', '3pl')).toEqual(['them']); // nekik
    expect(labels('postp', 'sg')).toEqual(['one person']); // szerintem
    expect(labels('num', 'poss-1pl', 'sg')).toEqual(['of us']); // kettőnk
    expect(labels('pron', 'poss-1pl', 'sg')).toEqual(['our, of us']); // egyikünk
    expect(labels('pron', 'accusative', 'pl')).toEqual(['plural', 'object marker']); // azokat
    expect(explain('azok', 'az', 'pron', ['nominative', 'pl']).parts?.[1].label).toBe('plural');
  });

  it('says only what there is to say', () => {
    expect(labels('noun', 'nominative', 'sg')).toEqual(['basic form']);
    expect(labels('noun', 'inessive', 'sg')).toEqual(['in']);
    expect(labels('noun')).toEqual([]);
  });

  it('leaves out no tag of a gold form but the unmarked ones', () => {
    for (const { pos, tags } of gold) {
      const said = explainTags(pos, tags).flatMap((l) => l.tags);
      expect(tags.filter((t) => !said.includes(t) && !['sg', 'nominative', 'present'].includes(t))).toEqual([]);
    }
  });
});

describe('explain', () => {
  it('labels each part and marks the stem', () => {
    expect(explain('házakban', 'ház', 'noun', ['inessive', 'pl'])).toMatchObject({
      labels: [{ label: 'plural' }, { label: 'in' }],
      parts: [
        { text: 'ház', label: '', tags: [], stem: true },
        { text: 'ak', label: 'plural', tags: ['pl'] },
        { text: 'ban', label: 'in', tags: ['inessive'] }
      ]
    });
    expect(explain('házaim', 'ház', 'noun', ['pl', 'poss-1sg']).parts?.[1]).toMatchObject({ text: 'aim', label: 'plural, my' });
  });

  it('gives the meaning, and no parts, where the stem changes', () => {
    const lovak = explain('lovak', 'ló', 'noun', ['nominative', 'pl']);
    expect(lovak.labels.map((l) => l.label)).toEqual(['plural']);
    expect(lovak).not.toHaveProperty('parts');
  });

  it('knows the traditional "I" of -ik verbs', () => {
    const would = ['1sg', 'conditional', 'indefinite', 'present'];
    expect(splitForm('fortélyoskodnám', 'fortélyoskodik', 'verb', would)?.map((p) => p.text)).toEqual(['fortélyoskod', 'ná', 'm']);
    expect(splitForm('olvasnám', 'olvas', 'verb', would)).toBeUndefined();
  });

  it('keeps the capital of the text', () => {
    expect(splitForm('Almát', 'alma', 'noun', ['accusative', 'sg'])?.map((p) => p.text)).toEqual(['Almá', 't']);
  });

  it('never divides a misspelling, another word, or a tag it does not know', () => {
    expect(splitForm('almat', 'alma', 'noun', ['accusative', 'sg'])).toBeUndefined();
    expect(splitForm('almák', 'ház', 'noun', ['nominative', 'pl'])).toBeUndefined();
    // Its -k is "their", not a plural: elei is plural already.
    expect(splitForm('eleiket', 'elei', 'noun', ['accusative', 'pl'])).toBeUndefined();
    expect(splitForm('olvasék', 'olvas', 'verb', ['1sg', 'archaic', 'indefinite', 'past'])).toBeUndefined();
    expect(splitForm('ház', 'ház', 'noun', ['nominative', 'sg'])).toBeUndefined();
    expect(splitForm('nekem', 'neki', 'pron', ['sg'])).toBeUndefined();
  });
});

describe('cutCase', () => {
  it('finds the possessive form under every case ending of the gold set', () => {
    // From the hand-written divisions: könyv|em|et is könyvem + accusative.
    const items = gold.filter((i) => i.division !== 'NONE' && i.division.split('|').length === 3 && i.tags.some((t) => t.startsWith('poss-')));
    expect(items.length).toBeGreaterThan(40);
    for (const { form, tags, division } of items) {
      const [stem, owner] = division.split('|');
      const owned = stem + owner.replace(/á$/, 'a').replace(/é$/, 'e');
      const name = tags.find((t) => !t.startsWith('poss-') && t !== 'sg' && t !== 'pl');
      expect(cutCase(form)).toContainEqual(expect.objectContaining({ base: owned, case: name }));
    }
  });

  it('works on a changed stem too', () => {
    const pairs = 'kezemben kezem, kezét keze, lovával lova, nevében neve, anyjának anyja, fiával fia, szüleimmel szüleim, ajtajában ajtaja, tetején teteje, utunkon utunk, álmomban álmom, bokraiban bokrai';
    for (const pair of pairs.split(', ')) {
      const [form, owned] = pair.split(' ');
      expect(cutCase(form).map((c) => c.base)).toContain(owned);
    }
  });

  it('says when only the word itself can decide the vowel', () => {
    // A long ő, á and so on before the plural -i- decides (aknamező: minefield).
    for (const [form, wrong] of [['aknamezőimben', 'aknamezőimban'], ['mezőinknek', 'mezőinknak'], ['babáimra', 'babáimre'], ['hajóidhoz', 'hajóidhez']]) {
      expect(cutCase(form)).toMatchObject([{ vowel: expect.any(String) }]);
      expect(cutCase(form)[0]).not.toHaveProperty('unproven');
      expect(cutCase(wrong)).toEqual([]);
    }
    // No vowel at all, or a foreign y, decides nothing.
    for (const form of ['DVD-mben', 'DVD-mban', 'ladymnek', 'ladymnak']) expect(cutCase(form)).toMatchObject([{ unproven: true }]);
    expect(cutCase('kávémban')).toEqual([{ base: 'kávém', case: 'inessive', vowel: 'back', unproven: true }]);
    expect(cutCase('kávémben')).toEqual([{ base: 'kávém', case: 'inessive', vowel: 'front', unproven: true }]);
    // The possessive itself shows it, also in a word that has both kinds.
    expect(cutCase('hoteljaimban')).toEqual([{ base: 'hoteljaim', case: 'inessive', vowel: 'back' }]);
    expect(cutCase('hoteljaimben')).toEqual([]);
    expect(cutCase('eleimban')).toEqual([]);
    expect(cutCase('kávémért')).toEqual([{ base: 'kávém', case: 'causal-final' }]);
  });

  it('refuses an ending that does not fit the word', () => {
    for (const wrong of ['könyvemat', 'házamnek', 'könyvünkhez', 'házamval', 'házaban', 'házámban'])
      expect(cutCase(wrong).filter((c) => ['könyvem', 'házam', 'könyvünk', 'háza'].includes(c.base))).toEqual([]);
    expect(cutCase('kertben')).toEqual([]);
  });
});
