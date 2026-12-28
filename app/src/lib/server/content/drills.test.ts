import { describe, expect, it } from 'vitest';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { certainForm, fillSlot, tilesMake, wrongArticle } from '../../../../scripts/drill-frames.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import { collectAudio } from '../../../../scripts/audio-lib.mjs';

const type = contentTypes.find((t) => t.name === 'drills')!;
const form = { id: 'f1', ask: 'form', hu: 'A(z) ___ vagyok.', en: 'I am in the ___.', pos: 'noun', tags: ['inessive', 'sg'], fillers: { bolt: 'shop' } };
const choice = { id: 'f2', ask: 'choice', hu: 'A(z) ___ vagyok.', en: 'I am in the shop.', options: ['boltban', 'bolton'], answer: 'boltban' };

function discover(drill: object, options = { includeDrafts: true }) {
  const dir = mkdtempSync(join(tmpdir(), 'content-drills-'));
  mkdirSync(join(dir, 'drills'));
  cpSync('content/skills.yaml', join(dir, 'skills.yaml'));
  const doc = { id: 'd', title: 'D', skill: 'inessive-superessive', level: 'A2', version: 1, status: 'draft', frames: [form, choice], ...drill };
  writeFileSync(join(dir, 'drills/d.yaml'), stringify(doc));
  return type.discover(dir, options);
}

describe('drill files', () => {
  it('are read, and drafts only when asked for', () => {
    expect(discover({})).toHaveLength(1);
    expect(discover({}, { includeDrafts: false })).toEqual([]);
    expect(discover({ status: 'reviewed' }, { includeDrafts: false })).toHaveLength(1);
  });

  it.each([
    ['no slot', { frames: [{ ...form, hu: 'A boltban vagyok.' }] }, /hu needs exactly one ___/],
    ['two slots', { frames: [{ ...form, hu: 'A(z) ___ és ___.' }] }, /hu needs exactly one ___/],
    ['no slot in the English', { frames: [{ ...form, en: 'I am there.' }] }, /en needs exactly one ___/],
    ['a tag that is not canonical', { frames: [{ ...form, tags: ['inessive', 'singular'] }] }, /tags/],
    ['no part of speech', { frames: [{ ...form, pos: undefined }] }, /pos: Required/],
    ['a part of speech the dictionary has not', { frames: [{ ...form, pos: 'NOUN' }] }, /pos/],
    ['the same tag twice', { frames: [{ ...form, tags: ['sg', 'sg'] }] }, /the same tag twice/],
    ['no fillers', { frames: [{ ...form, fillers: {} }] }, /a frame needs fillers/],
    ['a fixed article that does not fit', { frames: [{ ...form, hu: 'A ___ vagyok.', fillers: { iskola: 'school' } }] }, /"A iskola vagyok\." has the wrong article/],
    ['an answer that is not an option', { frames: [{ ...choice, answer: 'boltnál' }] }, /answer is not one of the options/],
    ['the same option twice', { frames: [{ ...choice, options: ['boltban', 'boltban'] }] }, /two options read the same/],
    ['a frame id twice', { frames: [form, { ...choice, id: 'f1' }] }, /duplicate frame id/],
    ['a field nobody reads', { frames: [{ ...form, filler: 'bolt' }] }, /filler/],
    ['a skill that is not in skills.yaml', { skill: 'inesive' }, /unknown skill tag "inesive"/]
  ])('are refused with %s', (_, drill, message) => {
    expect(() => discover(drill)).toThrow(message);
  });
});

describe('listening frames', () => {
  const item = { hu: 'fél nyolc', en: '7:30', value: '7:30' };
  const listen = { id: 'l', ask: 'listen', of: 'time', write: true, items: [item, { hu: 'nyolc óra', en: '8:00', value: '8:00', voice: 'm' }] };

  it('are read, and ask for one voice per item', () => {
    const docs = discover({ frames: [listen] });
    expect(type.audioStrings(docs)).toEqual([
      { text: 'fél nyolc', voices: 'single' },
      { text: 'nyolc óra', voices: 'male' }
    ]);
    // Wanted both ways, a text gets the pair.
    const both = [{ ...type, audioStrings: () => [{ text: 'a', voices: 'single' }, { text: 'a', voices: 'male' }], discover: () => docs }];
    expect(collectAudio('unused', both as never)).toEqual([{ text: 'a', voices: 'paired' }]);
  });

  it.each([
    ['the same thing said twice', { ...listen, items: [item, item] }, /the same thing said twice/],
    ['write without a kind of quantity', { ...listen, of: undefined }, /write needs of/],
    ['no value to judge', { ...listen, write: false, items: [{ hu: 'fél nyolc', en: '7:30' }] }, /of time needs a value like 7:30/],
    ['an answer that is not an option', { ...listen, items: [{ ...item, options: ['7:30', '8:30'], answer: '9:30' }] }, /answer must be one of options/],
    ['a price as a time', { ...listen, items: [{ ...item, value: '1500' }] }, /of time needs a value like 7:30/],
    ['a time on the 24-hour clock', { ...listen, items: [{ ...item, value: '19:30' }] }, /of time needs a value like 7:30/],
    ['two ways of saying one time', { ...listen, items: [item, { ...item, hu: 'hét óra harminc perc' }] }, /two items with the same value/],
    ['a date to be typed', { ...listen, of: 'date', items: [{ hu: 'március tizenötödike', en: '15 March', value: '03-15' }] }, /a date is picked from options/],
    ['an answer without options', { ...listen, items: [{ ...item, answer: '7:30' }] }, /answer must be one of options/]
  ])('are refused with %s', (_, frame, message) => expect(() => discover({ frames: [frame] })).toThrow(message));
});

it('content:qa reads a prefix in its sentence, not as a word of its own', () => {
  const docs = discover({ frames: [{ ...choice, hu: 'Anna ___megy a boltba.', options: ['be-', 'ki-'], answer: 'be-' }] });
  expect(type.hungarianStrings(docs).map((s) => s.text)).toEqual(['Anna bemegy a boltba.']);
});

describe('order frames', () => {
  const order = { id: 'o', ask: 'order', en: "I didn't read the book.", note: "end with 'a könyvet'", words: ['nem', 'olvastam', 'el', 'a könyvet'], answer: 'Nem olvastam el a könyvet.', why: 'After nem the prefix follows the verb.' };

  it('are read, and content:qa gets their Hungarian', () => {
    const docs = discover({ frames: [order] });
    expect(type.hungarianStrings(docs).filter((s) => s.at.startsWith('frames')).map((s) => [s.at, s.text])).toEqual([
      ['frames[o].note', 'a könyvet'],
      ['frames[o].answer', 'Nem olvastam el a könyvet.']
    ]);
    expect(type.items(docs)).toEqual([]);
  });

  it.each([
    ['tiles in another order', { words: ['nem', 'el', 'olvastam', 'a könyvet'] }, /frame o: the words, joined in the order/],
    ['a tile missing', { words: ['nem', 'olvastam', 'el'] }, /frame o: the words, joined/],
    ['a tile with the full stop, which shows the end', { words: ['nem', 'olvastam', 'el', 'a könyvet.'] }, /frame o: the words, joined/],
    ['an answer without its full stop', { answer: 'Nem olvastam el a könyvet' }, /frame o: the words, joined/],
    ['a second accepted answer', { answer: ['Nem olvastam el a könyvet.', 'A könyvet nem olvastam el.'] }, /answer: Expected string/],
    ['a space at the end of a tile', { words: ['nem ', 'olvastam', 'el', 'a könyvet'] }, /no space at its ends/],
    ['two tiles', { words: ['nem', 'olvastam'], answer: 'Nem olvastam.' }, /words/],
    ['no reason line', { why: undefined }, /why: Required/],
    ['a slot', { hu: '___' }, /hu/]
  ])('are refused with %s', (_, change, message) => expect(() => discover({ frames: [{ ...order, ...change }] })).toThrow(message));

  it('keep the capital of a name, and a question its mark', () => {
    expect(tilesMake(['Anna', 'nem', 'jön'], 'Anna nem jön.')).toBe(true);
    expect(tilesMake(['mikor', 'jön', 'Anna'], 'Mikor jön Anna?')).toBe(true);
  });
});

it('the documented listening example is a drill as it stands', () => {
  const doc = readFileSync('../docs/content-authoring.md', 'utf8').split('### Listening: asking by ear')[1];
  const { frames } = parse(doc.split('```yaml\n')[1].split('```')[0]);
  expect(discover({ frames })[0].frames).toHaveLength(3);
});

describe('fillSlot', () => {
  it('writes the article the word needs, and a capital at the start', () => {
    expect(fillSlot('A(z) ___ vagyok.', 'étteremben')).toBe('Az étteremben vagyok.');
    expect(fillSlot('A(z) ___ vagyok.', 'boltban')).toBe('A boltban vagyok.');
    expect(fillSlot('Hideg van a(z) ___.', 'étteremben', '___ (étterem)')).toBe('Hideg van az ___ (étterem).');
    expect(fillSlot('___ vagyok.', 'boltban')).toBe('Boltban vagyok.');
  });

  it('joins an ending to its word without the hyphen', () => {
    expect(fillSlot('a ház___ vagyok', '-ban')).toBe('A házban vagyok');
    expect(fillSlot('a ház___ vagyok', '—')).toBe('A ház vagyok');
    expect(fillSlot('Ez ___ végződés.', '-ban')).toBe('Ez -ban végződés.');
  });

  it('joins a prefix to its verb without the hyphen', () => {
    expect(fillSlot('Anna ___megy a boltba.', 'be-')).toBe('Anna bemegy a boltba.');
    expect(fillSlot('___megyek a boltba.', 'be-')).toBe('Bemegyek a boltba.');
    expect(fillSlot('Anna ___megy a boltba.', '—')).toBe('Anna megy a boltba.');
    expect(fillSlot('Anna ___megy a boltba.', 'be-', '___')).toBe('Anna ___megy a boltba.');
    expect(fillSlot('A ___ igekötő.', 'be-')).toBe('A be- igekötő.');
  });

  it('only calls an article wrong when it stands before the slot', () => {
    expect(wrongArticle('Az ___ van.', 'bolt')).toBe(true);
    expect(wrongArticle('Az asztal a(z) ___ van.', 'bolt')).toBe(false);
    expect(wrongArticle('Ma ___ vagyok.', 'étterem')).toBe(false);
  });
});

describe('certainForm', () => {
  const row = (form: string | null, tags: string[] | null, { pos = 'noun', uncertain = false } = {}) => ({ pos, form, tags, uncertain });
  const frame = { pos: 'noun', tags: ['inessive', 'sg'] };
  it.each([
    ['exactly the tags', [row('boltban', ['inessive', 'sg']), row('boltomban', ['inessive', 'poss-1sg', 'sg']), row('boltokban', ['inessive', 'pl'])], 'boltban'],
    ['the part of speech', [row('nappaliban', ['inessive', 'sg']), row('x', ['inessive', 'sg'], { pos: 'adj' })], 'nappaliban'],
    ['one spelling in two entries', [row('a', ['inessive', 'sg']), row('a', ['inessive', 'sg'])], 'a'],
    ['a certain form beside an uncertain one', [row('a', ['inessive', 'sg']), row('b', ['inessive', 'sg'], { uncertain: true })], 'a']
  ])('goes by %s', (_, rows, form) => {
    expect(certainForm(rows, frame)).toEqual({ form });
  });
  it.each([
    ['no form', [row('boltok', ['nominative', 'pl'])], 'has no such form'],
    ['an entry without forms', [row(null, null)], 'has no such form'],
    ['two forms', [row('hotelben', ['inessive', 'sg']), row('hotelban', ['inessive', 'sg'])], 'has 2 such forms (hotelben, hotelban)'],
    ['two forms in two entries', [row('a', ['inessive', 'sg']), row('b', ['inessive', 'sg'])], 'has 2 such forms (a, b)'],
    ['only an uncertain form', [row('a', ['inessive', 'sg'], { uncertain: true })], 'has only a doubtful form (a)'],
    ['a word of another part of speech', [row('a', ['inessive', 'sg'], { pos: 'adj' })], 'is not a noun in the dictionary']
  ])('refuses %s', (_, rows, problem) => {
    expect(certainForm(rows, frame)).toEqual({ problem });
  });
});
