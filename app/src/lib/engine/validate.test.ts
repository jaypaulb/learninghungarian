import { describe, it, expect } from 'vitest';
import { classifyAnswer, classifyAny, classifySequence, normalize, scrambledOrder, stripDiacritics } from './validate';

describe('normalize', () => {
  it('trims, lowercases, collapses whitespace', () => {
    expect(normalize('  Szia   Világ  ')).toBe('szia világ');
  });
  it('counts an answer that differs only in punctuation as right, not a lost decimal comma', () => {
    expect(classifyAnswer('Anna magasabb mint Paul', 'Anna magasabb, mint Paul.')).toBe('correct');
    expect(classifyAnswer('nem magyar, hanem angol', 'Nem magyar hanem angol')).toBe('correct');
    expect(classifyAnswer('Anna magasabb mint Pál', 'Anna magasabb, mint Pal.')).toBe('accent');
    expect(classifyAnswer('35', '3,5')).toBe('wrong');
  });

  it('ignores trailing sentence punctuation', () => {
    expect(normalize('Ők tanárok.')).toBe('ők tanárok');
    expect(normalize('Hol vagy?')).toBe('hol vagy');
  });
});

describe('stripDiacritics', () => {
  it('maps all nine Hungarian diacritics', () => {
    expect(stripDiacritics('áéíóöőúüű')).toBe('aeiooouuu');
  });
  it('leaves plain ascii alone', () => {
    expect(stripDiacritics('szia')).toBe('szia');
  });
});

describe('classifyAnswer', () => {
  it('accepts either clock separator and an optional leading zero on the hour', () => {
    for (const time of ['03.00', '3:00', '03:00']) expect(classifyAnswer(time, '3.00')).toBe('correct');
    expect(classifyAnswer('8.30', '08:30')).toBe('correct');
    expect(classifyAnswer('12.00', '12:00')).toBe('correct');
    expect(classifyAnswer('12.00-ig', '12:00-ig')).toBe('correct');
    expect(classifyAnswer('From 03:00 to 8.30.', 'From 3.00 to 08:30')).toBe('correct');
  });
  it('keeps suffixes, minutes, decimal commas and non-time numbers distinct', () => {
    expect(classifyAnswer('12.00-ig', '12.00')).toBe('wrong');
    expect(classifyAnswer('3.00', '3.30')).toBe('wrong');
    expect(classifyAnswer('3,5', '3.5')).toBe('wrong');
    expect(classifyAnswer('3,00', '3:00')).toBe('wrong');
    expect(classifyAnswer('25.00', '25:00')).toBe('wrong');
    expect(classifyAnswer('3.60', '03:60')).toBe('wrong');
    expect(classifyAnswer('2026.03.01', '2026.3:01')).toBe('wrong');
  });
  it('exact match is correct', () => {
    expect(classifyAnswer('vagyok', 'vagyok')).toBe('correct');
  });
  it('case and whitespace differences are still correct', () => {
    expect(classifyAnswer('  Vagyok ', 'vagyok')).toBe('correct');
    expect(classifyAnswer('jó  napot', 'Jó napot')).toBe('correct');
  });
  it('accented answer typed without accents is accent-class', () => {
    expect(classifyAnswer('jo napot', 'jó napot')).toBe('accent');
    expect(classifyAnswer('szo', 'szó')).toBe('accent');
    expect(classifyAnswer('bunos', 'bűnös')).toBe('accent');
  });
  it('wrong diacritic (but right base word) is accent-class', () => {
    expect(classifyAnswer('szö', 'szó')).toBe('accent');
    expect(classifyAnswer('búnös', 'bűnös')).toBe('accent');
  });
  it('per-letter coverage: each diacritic degrades to accent, not wrong', () => {
    const pairs: Array<[string, string]> = [
      ['almafa', 'álmafa'],
      ['elet', 'élet'],
      ['iras', 'írás'],
      ['ora', 'óra'],
      ['ot', 'öt'],
      ['ot', 'őt'],
      ['ut', 'út'],
      ['ules', 'ülés'],
      ['tuz', 'tűz']
    ];
    for (const [input, expected] of pairs) {
      expect(classifyAnswer(input, expected), `${input} vs ${expected}`).toBe('accent');
    }
  });
  it('different word is wrong', () => {
    expect(classifyAnswer('vagy', 'vagyok')).toBe('wrong');
    expect(classifyAnswer('', 'vagyok')).toBe('wrong');
    expect(classifyAnswer('kutya', 'macska')).toBe('wrong');
  });
  it('accent-stripped collision still counts as accent (ot/öt/őt)', () => {
    expect(classifyAnswer('öt', 'őt')).toBe('accent');
  });
});

describe('classifySequence', () => {
  it('correct order is correct', () => {
    expect(classifySequence(['Én', 'tanár', 'vagyok'], 'én tanár vagyok')).toBe('correct');
  });
  it('wrong order is wrong', () => {
    expect(classifySequence(['tanár', 'én', 'vagyok'], 'én tanár vagyok')).toBe('wrong');
  });
  it('missing accents in tiles degrade to accent-class', () => {
    expect(classifySequence(['en', 'tanar', 'vagyok'], 'én tanár vagyok')).toBe('accent');
  });
});

describe('classifyAny', () => {
  it('takes the best class of several right answers', () => {
    expect(classifyAny('várjál!', ['várj', 'várjál'])).toBe('correct');
    expect(classifyAny('varjal', ['várj', 'várjál'])).toBe('accent');
    expect(classifyAny('várjon', ['várj', 'várjál'])).toBe('wrong');
  });
});

describe('scrambledOrder', () => {
  const show = (words: string[]) => scrambledOrder(words, words.join(' ')).map((i) => words[i]);
  it('keeps every tile but never shows the answer', () => {
    const words = ['Minden', 'jó,', 'ha', 'a', 'vége', 'jó.'];
    expect(show(words).sort()).toEqual([...words].sort());
    expect(show(words)).not.toEqual(words);
  });
  it('reverses when the alphabetical order is the answer', () => {
    expect(show(['Anna', 'Paul', 'vagy'])).toEqual(['vagy', 'Paul', 'Anna']);
    const tiles = ['fog', 'jönni', 'ma']; // a drill's tiles have no capital and no full stop
    expect(scrambledOrder(tiles, 'Fog jönni ma.')).toEqual([2, 1, 0]);
  });
});
