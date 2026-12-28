/**
 * How a word form divides into stem and endings, only where that is certain. The endings follow the
 * tables in Wikipedia's "Hungarian noun phrase" and "Hungarian verbs" and Wiktionary's "Appendix:
 * Hungarian possessive suffixes" (read 2026-12-28). Measured by explain.gold.tsv.
 *
 * Conventions: a linking vowel belongs to the ending after it (ház|ak), and an ending that says
 * several things at once is one part (ház|aim "my, several"; olvas|om "I … it").
 */
import { explainTags, type Label } from './labels';
import { CASES, PERSONS } from './tags';

export interface Part {
  /** As written: all parts together are the form. */
  text: string;
  /** What this part means; empty for the stem. */
  label: string;
  tags: string[];
  stem?: true;
}

export interface Explanation {
  labels: Label[];
  /** Only when the division is certain, given the reading. */
  parts?: Part[];
}

/** One ending: its possible shapes. A leading `=` stands for the letter before it, doubled. */
interface Ending {
  tags: string[];
  shapes: string[];
}

const list = (shapes: string) => shapes.split(' ');

const PLURAL = list('k ok ek ök ak');
/** After a plural or a possessive the object ending is always -at/-et, or a bare -t after a vowel. */
const OBJECT_AFTER_ENDING = list('t at et');
const CASE_ENDINGS: Record<string, string[]> = {
  accusative: list('t ot et öt at'),
  dative: list('nak nek'),
  instrumental: list('val vel =al =el'),
  'causal-final': list('ért'),
  translative: list('vá vé =á =é'),
  terminative: list('ig'),
  'essive-formal': list('ként'),
  'essive-modal': list('ul ül'),
  inessive: list('ban ben'),
  superessive: list('n on en ön'),
  adessive: list('nál nél'),
  illative: list('ba be'),
  sublative: list('ra re'),
  allative: list('hoz hez höz'),
  elative: list('ból ből'),
  delative: list('ról ről'),
  ablative: list('tól től'),
  temporal: list('kor')
};
/** By owner, for one thing owned and for several. */
const POSSESSIVE: Record<string, { sg: string[]; pl: string[] }> = {
  '1sg': { sg: list('m om em öm am'), pl: list('im aim eim jaim jeim') },
  '2sg': { sg: list('d od ed öd ad'), pl: list('id aid eid jaid jeid') },
  '3sg': { sg: list('a e ja je'), pl: list('i ai ei jai jei') },
  '1pl': { sg: list('nk unk ünk'), pl: list('ink aink eink jaink jeink') },
  '2pl': { sg: list('tok tek tök otok etek ötök atok'), pl: list('itok itek aitok eitek jaitok jeitek') },
  '3pl': { sg: list('uk ük juk jük'), pl: list('ik aik eik jaik jeik') }
};

type Persons = Record<string, string[]>;
const persons = (...shapes: string[]): Persons => Object.fromEntries(PERSONS.map((p, i) => [p, list(shapes[i])]));

const PRESENT = {
  indefinite: persons('ok ek ök', 'sz asz esz ol el öl', '', 'unk ünk', 'tok tek tök otok etek ötök', 'nak nek anak enek'),
  definite: persons('om em öm', 'od ed öd', 'ja i =a', 'juk jük =uk =ük', 'játok itek =átok', 'ják ik =ák'),
  'object-2nd': { '1sg': list('lak lek alak elek') }
};
const PAST = list('t tt ott ett ött');
/** After the past marker, and after the subjunctive one except in the persons below. */
const AFTER_MARKER = {
  indefinite: persons('am em', 'ál él', '', 'unk ünk', 'atok etek', 'ak ek'),
  definite: persons('am em', 'ad ed', 'a e', 'uk ük', 'átok étek', 'ák ék'),
  'object-2nd': { '1sg': list('alak elek') }
};
const REQUEST_INDEFINITE = { ...AFTER_MARKER.indefinite, ...{ '1sg': list('ak ek'), '3sg': list('on en ön'), '3pl': list('anak enek') } };
const WOULD = list('ná né aná ené');
const AFTER_WOULD = {
  indefinite: persons('k', 'l', '', 'nk', 'tok tek', 'nak nek'),
  definite: persons('m', 'd', '', 'nk', 'tok tek', 'k'),
  'object-2nd': { '1sg': list('lak lek') }
};
const INFINITIVE = persons(
  'nom nem nöm anom enem', 'nod ned nöd anod ened', 'nia nie ania enie',
  'nunk nünk anunk enünk', 'notok netek nötök anotok enetek', 'niuk niük aniuk eniük'
);
/** Endings that make another kind of word from the verb. */
const DERIVED: Record<string, string[]> = {
  infinitive: list('ni ani eni'),
  'present-participle': list('ó ő'),
  'past-participle': PAST,
  'future-participle': list('andó endő'),
  'adverbial-participle': list('va ve ván vén'),
  'verbal-noun': list('ás és'),
  causative: list('at et tat tet')
};

const isVowel = (letter = '') => /[aáeéiíoóöőuúüű]/.test(letter);
const lengthen = (s: string) => s.replace(/a$/, 'á').replace(/e$/, 'é');

/** Takes the wanted tags out of `left` and returns the one that was there. */
const take = (left: Set<string>, wanted: string[]) => {
  const tag = wanted.find((t) => left.has(t));
  if (tag) left.delete(tag);
  return tag;
};

/** The endings a noun, adjective, number or pronoun with these tags has, or null if not known. */
function nominalEndings(left: Set<string>): Ending[] | null {
  if (take(left, ['comparative'])) return [{ tags: ['comparative'], shapes: list('bb obb ebb abb') }];
  const endings: Ending[] = [];
  const number = take(left, ['sg', 'pl']) as 'sg' | 'pl' | undefined;
  const owner = take(left, PERSONS.map((p) => `poss-${p}`));
  if (owner) {
    if (!number) return null;
    endings.push({ tags: number === 'pl' ? ['pl', owner] : [owner], shapes: POSSESSIVE[owner.slice(5)][number] });
  } else if (number === 'pl') endings.push({ tags: ['pl'], shapes: PLURAL });
  if (take(left, ['nonattributive-possessive'])) {
    const owned = take(left, ['possessed-sg', 'possessed-pl']);
    if (!owned) return null;
    endings.push({ tags: ['nonattributive-possessive', owned], shapes: [owned === 'possessed-pl' ? 'éi' : 'é'] });
  }
  const grammaticalCase = take(left, CASES);
  if (grammaticalCase && grammaticalCase !== 'nominative') {
    const shapes = grammaticalCase === 'accusative' && endings.length ? OBJECT_AFTER_ENDING : CASE_ENDINGS[grammaticalCase];
    endings.push({ tags: [grammaticalCase], shapes });
  }
  return endings;
}

/** The possible rows of endings of a verb form with these tags; none if not known. */
function verbEndings(stem: string, ik: boolean, left: Set<string>): Ending[][] {
  if (left.has('negative')) {
    const whole = ['negative', 'potential', 'present-participle'];
    whole.forEach((t) => left.delete(t));
    return [[{ tags: whole, shapes: list('hatatlan hetetlen') }]];
  }
  const can = take(left, ['potential']);
  const start: Ending[] = can ? [{ tags: ['potential'], shapes: list('hat het') }] : [];
  const person = take(left, PERSONS);
  if (person && take(left, ['infinitive'])) return [[...start, { tags: ['infinitive', person], shapes: INFINITIVE[person] }]];
  const derived = take(left, Object.keys(DERIVED));
  if (derived) return person ? [] : [[...start, { tags: [derived], shapes: DERIVED[derived] }]];

  const object = take(left, ['definite', 'indefinite', 'object-2nd']) as keyof typeof PRESENT | undefined;
  if (!person || !object) return [];
  const who = [person, object];
  const ending = (table: Persons) => ({ tags: who, shapes: (table[person] ?? []).filter(Boolean) });
  /** A mood or past marker and the person; one part where the person has no ending of its own. */
  const marked = (marker: string, shapes: string[], table: Persons, alone = shapes) =>
    table[person]?.[0]
      ? [...start, { tags: [marker], shapes }, ending(table)]
      : [...start, { tags: [marker, ...who], shapes: alone }];

  if (take(left, ['past'])) return [marked('past', PAST, AFTER_MARKER[object])];
  if (!take(left, ['present'])) return [];
  if (take(left, ['conditional'])) {
    // The indefinite "I" has né in back-vowel verbs too (olvas|né|k); the bare third person is short.
    const shapes = person === '1sg' && object === 'indefinite' ? list('né ané ené') : WOULD;
    const rows = [marked('conditional', shapes, AFTER_WOULD[object], object === 'indefinite' ? list('na ne ana ene') : WOULD)];
    // The traditional "I" of -ik verbs: dolgoz|ná|m.
    if (person === '1sg' && object === 'indefinite' && ik) rows.push(marked('conditional', WOULD, AFTER_WOULD.definite));
    return rows;
  }
  if (take(left, ['subjunctive'])) {
    // -hat + j is -hass, and j rewrites the last letter of a stem in -sz and the like.
    if (can || /(sz|zs|cs|dz)$/.test(stem)) return [];
    const last = stem.at(-1)!;
    const marker = [last === 't' ? 's' : /[sz]/.test(last) ? last : 'j'];
    const table = object === 'indefinite' ? REQUEST_INDEFINITE : AFTER_MARKER[object];
    const rows = [marked('subjunctive', marker, table)];
    if (person === '1sg' && object === 'indefinite' && ik) rows[0].at(-1)!.shapes.push('am', 'em');
    // The short requests: vár|j, vár|d, tanít|s|d.
    if (person === '2sg' && object === 'indefinite') rows.push([{ tags: ['subjunctive', ...who], shapes: marker }]);
    if (person === '2sg' && object === 'definite')
      rows.push(
        last === 't'
          ? [{ tags: ['subjunctive'], shapes: marker }, { tags: who, shapes: ['d'] }]
          : [{ tags: ['subjunctive', ...who], shapes: ['d'] }]
      );
    return rows;
  }
  const present = ending(PRESENT[object]);
  if (ik && object === 'indefinite' && !can) {
    if (person === '1sg') present.shapes.push('om', 'em', 'öm');
    if (person === '3sg') present.shapes.push('ik');
  }
  // "He, she or it" has no ending of its own.
  if (!present.shapes.length) return can ? [[{ tags: ['potential', ...who], shapes: start[0].shapes }]] : [];
  return [[...start, present]];
}

/** A final a/e stays short before these. */
const UNLENGTHENED = ['ként', 'kor'];

/** Every way to write `rest` as these endings, after `before`. */
function match(before: string, rest: string, endings: Ending[]): string[][] {
  const [ending, ...others] = endings;
  if (!ending) return rest ? [] : [[]];
  return ending.shapes.flatMap((shape) => {
    const last = before.at(-1);
    if (shape.startsWith('=') && isVowel(last)) return [];
    const written = shape.replace('=', last ?? '');
    // The final a/e of "his" is long before a case ending: ház|á|ban, but ház|a|ként.
    const text = others.length && !UNLENGTHENED.some((s) => others[0].shapes.includes(s)) ? lengthen(written) : written;
    return rest.startsWith(text) ? match(before + text, rest.slice(text.length), others).map((m) => [text, ...m]) : [];
  });
}

/** Already plural in the source's table, so its -k is not "plural": eleik (their ancestors). */
const PLURAL_WORDS = ['elei'];
const NOMINAL = ['noun', 'name', 'adj', 'num', 'pron', 'det', 'verb' /* its participle, declined */];

/**
 * Divides a form into its stem and endings, or gives nothing where that is not certain: the stem
 * must be the dictionary form itself, except that a final a/e may be long (almá|t) and an -ik verb
 * gives up its -ik (dolgoz|om), and the rest must be exactly the endings of the tags.
 */
export function splitForm(form: string, lemma: string, pos: string, tags: string[]): Part[] | undefined {
  // A capital at the start of a sentence is not a different word.
  const lower = form.charAt(0).toLowerCase() + form.slice(1);
  const word = lemma.charAt(0) === lemma.charAt(0).toLowerCase() ? lower : form;
  const left = new Set(tags);
  let stem = lemma;
  let rows: Ending[][];
  let prefix = '';
  if (pos === 'verb' && !tags.some((t) => CASES.includes(t) || t === 'sg' || t === 'pl')) {
    const ik = lemma.endsWith('ik');
    if (ik) stem = lemma.slice(0, -2);
    rows = verbEndings(stem, ik, left);
  } else {
    if (!NOMINAL.includes(pos) || PLURAL_WORDS.includes(lemma)) return;
    // The superlative is leg- and the comparative: leg|nagy|obb.
    if (left.delete('superlative')) {
      prefix = 'leg';
      left.add('comparative');
    }
    const endings = nominalEndings(left);
    rows = endings ? [endings] : [];
    if (endings?.length && !endings[0].shapes.includes('ként')) stem = lengthen(lemma);
  }
  // A tag with no known ending: say nothing.
  if (left.size) return;
  const start = prefix + stem;
  if (!stem || !word.startsWith(start)) return;
  const found = rows.filter((r) => r.length).flatMap((row) => match(start, word.slice(start.length), row).map((texts) => ({ row, texts })));
  if (new Set(found.map((f) => f.texts.join('|'))).size !== 1) return;

  const [{ row, texts }] = found;
  const pieces: Part[] = [
    ...(prefix ? [{ text: prefix, tags: ['superlative'], label: '' }] : []),
    { text: stem, tags: [], label: '', stem: true },
    ...row.map((e, i) => ({ text: texts[i], tags: e.tags, label: '' }))
  ];
  let at = 0;
  // Taken by itself the -k of a pronoun has no case tag beside it, but it is a plain plural (az|ok).
  const kind = pos === 'pron' ? 'adj' : pos;
  return pieces.map((p) => ({
    ...p,
    text: form.slice(at, (at += p.text.length)),
    label: explainTags(kind, p.tags).map((l) => l.label).join(', ')
  }));
}

/** What the grammar of a reading means, and the division of the form where that is certain. */
export function explain(form: string, lemma: string, pos: string, tags: string[]): Explanation {
  const parts = splitForm(form, lemma, pos, tags);
  return { labels: explainTags(pos, tags), ...(parts && { parts }) };
}

/**
 * Whether -ban (back) or -ben (front) follows this possessive form, or nothing where its vowels do
 * not decide: i, í and é go either way (kávém, barátném; kocsim, akim), and so does a foreign y (ladym).
 */
function harmony(owned: string): 'back' | 'front' | undefined {
  // Several things owned: the vowel before the i shows it (hoteljaim, eleim, aknamezőim).
  const last = /([aáeoóöőuúüű])i[mdnk]*$/.exec(owned)?.[1] ?? /([aáeéiíoóöőuúüűy])[^aáeéiíoóöőuúüűy]*$/.exec(owned.toLowerCase())?.[1];
  if (!last) return;
  return 'eöőüű'.includes(last) ? 'front' : 'aáoóuú'.includes(last) ? 'back' : undefined;
}

interface Cased {
  form: string;
  /** The kind of ending, where it has two (-ban, -ben): wrong if the word's listed forms take only the other. */
  vowel?: 'back' | 'front';
  /** The vowels of the possessive do not decide: right only if a listed form of the word shows it. */
  unproven?: true;
}

/** A possessive form (könyvem) with a case ending, as it is written. Such words are fully regular. */
function addCase(owned: string, grammaticalCase: string): Cased[] {
  const last = owned.at(-1)!;
  const afterVowel = isVowel(last);
  const kind = harmony(owned);
  const rounded = /[öőüű][^aáeéiíoóöőuúüű]*$/.test(owned);
  const stem = CASE_ENDINGS[grammaticalCase].some((s) => UNLENGTHENED.includes(s)) ? owned : lengthen(owned);
  return CASE_ENDINGS[grammaticalCase].flatMap((shape): Cased[] => {
    const form = stem + shape.replace('=', last);
    if (['ért', 'ig', 'ként', 'kor'].includes(shape)) return [{ form }];
    if (grammaticalCase === 'accusative') {
      if (afterVowel) return shape === 't' ? [{ form }] : [];
      if (!/^[ae]t$/.test(shape)) return [];
    } else if (grammaticalCase === 'superessive') {
      if (afterVowel) return shape === 'n' ? [{ form }] : [];
      if (shape === 'n') return [];
    }
    // -val after a vowel, its v replaced after a consonant.
    if (/^[v=]/.test(shape) && afterVowel === shape.startsWith('=')) return [];
    const wants = /[aáoóu]/.test(shape) ? 'back' : 'front';
    // -hez or -höz, -en or -ön.
    if (/^h?[eö][nz]$/.test(shape) && shape.includes('ö') !== rounded) return [];
    return kind ? (kind === wants ? [{ form, vowel: wants }] : []) : [{ form, vowel: wants, unproven: true }];
  });
}

export interface Cut extends Omit<Cased, 'form'> {
  /** The possessive or -é form, to be looked up. */
  base: string;
  case: string;
  /** `base` is an -é form ("the one of": házé, házéi), not a possessive one. */
  theOneOf?: true;
  /** `base` is a word with no ending (hatkor): the dictionary tabulates no -kor form. */
  plain?: true;
}

/**
 * The dictionary has possessive, -é and case forms, but not two of these endings on one word
 * (könyvemet, házéban), and no -kor form (hatkor). Gives what such a word would be made of.
 */
export function cutCase(form: string): Cut[] {
  const cuts: Cut[] = [];
  const cut = (base: string, name: string, theOneOf?: true) => {
    const made = addCase(base, name).find((c) => c.form === form);
    if (!made) return;
    const { form: _, ...evidence } = made;
    cuts.push({ base, case: name, ...evidence, ...(theOneOf && { theOneOf }) });
  };
  for (const [name, shapes] of Object.entries(CASE_ENDINGS)) {
    for (const length of new Set(shapes.map((s) => s.length))) {
      const rest = form.slice(0, -length);
      const owned = shapes.some((s) => UNLENGTHENED.includes(s)) ? rest : rest.replace(/á$/, 'a').replace(/é$/, 'e');
      // Only what can be a possessive form; it saves a query for most words.
      if (/.(m|d|nk|t[oeö]k|[uüi]k|[aei])$/.test(owned)) cut(owned, name);
      // -é is long already and stays. -ul/-ül after it is not said (házéul).
      if (/.éi?$/.test(rest) && name !== 'essive-modal' && name !== 'temporal') cut(rest, name, true);
      if (name === 'temporal' && form === `${rest}kor` && rest) cuts.push({ base: rest, case: name, plain: true });
    }
  }
  return cuts;
}
