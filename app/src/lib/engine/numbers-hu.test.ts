import { describe, expect, it } from 'vitest';
import { classifyQuantity, dateWords, numberToWords, numberValue, ordinal, priceWords, timeWords } from './numbers-hu';

describe('numberToWords', () => {
  it.each([
    [0, 'nulla'],
    [2, 'kettő'],
    [10, 'tíz'],
    [11, 'tizenegy'],
    [12, 'tizenkettő'],
    [20, 'húsz'],
    [21, 'huszonegy'],
    [22, 'huszonkettő'],
    [29, 'huszonkilenc'],
    [30, 'harminc'],
    [101, 'százegy'],
    [102, 'százkettő'],
    [200, 'kétszáz'],
    [999, 'kilencszázkilencvenkilenc'],
    [1000, 'ezer'],
    [1001, 'ezeregy'],
    [1990, 'ezerkilencszázkilencven'],
    [2000, 'kétezer'],
    [2001, 'kétezer-egy'],
    [2026, 'kétezer-huszonhat'],
    [3000, 'háromezer'],
    [9999, 'kilencezer-kilencszázkilencvenkilenc'],
    [12_000, 'tizenkétezer'],
    [22_500, 'huszonkétezer-ötszáz'],
    [100_000, 'százezer'],
    [102_002, 'százkétezer-kettő'],
    [200_000, 'kétszázezer'],
    [999_999, 'kilencszázkilencvenkilencezer-kilencszázkilencvenkilenc']
  ])('%i is %s', (n, word) => expect(numberToWords(n)).toBe(word));

  it('refuses what it cannot say', () => {
    for (const n of [-1, 1_000_000_000, 1.5]) expect(() => numberToWords(n)).toThrow();
  });
});

describe('numberValue', () => {
  it('reads back what numberToWords and priceWords write', () => {
    for (const n of [0, 2, 10, 22, 100, 110, 1000, 1500, 2001, 22_500, 999_999, 2_000_000, 1_000_002]) {
      expect(numberValue(numberToWords(n))).toBe(n);
      expect(numberValue(priceWords(n).replace(/ forint$/, ''))).toBe(n);
    }
  });

  it.each(['', 'milliárd', 'millió', 'egyezer', 'kétezeregy', 'harmadik', 'fél', 'alma', 'száz-egy'])('%s is not a numeral', (word) =>
    expect(numberValue(word)).toBeNull()
  );
});

describe('prices, times and dates', () => {
  it('says két before a noun', () => {
    expect(priceWords(2)).toBe('két forint');
    expect(priceWords(112)).toBe('száztizenkét forint');
    expect(priceWords(1200)).toBe('ezerkétszáz forint');
  });

  it.each([
    [8, 0, 'nyolc óra'],
    [2, 0, 'két óra'],
    [12, 0, 'tizenkét óra'],
    [7, 15, 'negyed nyolc'],
    [7, 30, 'fél nyolc'],
    [1, 30, 'fél kettő'],
    [12, 30, 'fél egy'],
    [11, 45, 'háromnegyed tizenkettő'],
    [3, 20, 'három óra húsz perc'],
    [2, 2, 'két óra két perc']
  ])('%i:%i is %s', (h, m, words) => expect(timeWords(h, m)).toBe(words));

  it.each([
    [1, 1, 'január elseje'],
    [2, 2, 'február másodika'],
    [3, 15, 'március tizenötödike'],
    [4, 4, 'április negyedike'],
    [5, 6, 'május hatodika'],
    [6, 7, 'június hetedike'],
    [7, 8, 'július nyolcadika'],
    [8, 20, 'augusztus huszadika'],
    [9, 21, 'szeptember huszonegyedike'],
    [10, 23, 'október huszonharmadika'],
    [11, 30, 'november harmincadika'],
    [12, 31, 'december harmincegyedike']
  ])('month %i day %i is %s', (month, day, words) => expect(dateWords(month, day)).toBe(words));

  it('has the ordinals the audio check reads', () => {
    expect([1, 2, 3, 10, 12, 20, 30].map(ordinal)).toEqual(['első', 'második', 'harmadik', 'tizedik', 'tizenkettedik', 'huszadik', 'harmincadik']);
  });
});

describe('classifyQuantity', () => {
  const price = (input: string) => classifyQuantity(input, 'price', '1500', 'ezerötszáz forint');
  const time = (input: string) => classifyQuantity(input, 'time', '7:30', 'fél nyolc');

  it.each(['1500', '1 500', '1.500', '1,500', '1\u00a0500', '1500 Ft', '1500Ft', '1 500 forint', '1500,- Ft', '1500 HUF', 'ezerötszáz forint', 'Ezerötszáz.', 'ezer ötszáz forint', 'egyezer-ötszáz forint', 'ezerötszáz Ft', '1500,00 Ft'])(
    'takes the price written %s',
    (input) => expect(price(input)).toBe('correct')
  );

  it.each(['150', '15 00', '1.50', '5100', 'ezerötven forint', '1500,50', '1500 euro', ''])('refuses the price %s', (input) =>
    expect(price(input)).toBe('wrong')
  );

  it.each(['7:30', '07:30', '19:30', '7.30', '7h30', '730', '1930', '7 30', '7 óra 30 perc', 'fél nyolc', 'félnyolc', 'hét óra harminc', 'hét óra harminc perc', 'tizenkilenc óra harminc perc', 'fél 8', 'fél8'])(
    'takes the time written %s',
    (input) => expect(time(input)).toBe('correct')
  );

  it.each(['8:30', '7:00', '31:30', 'fél hét', 'nyolc óra harminc', 'fél 7', '730 perc'])('refuses the time %s', (input) => expect(time(input)).toBe('wrong'));

  it('takes 8:55 in words with or without units', () => {
    const write = (input: string) => classifyQuantity(input, 'time', '8:55', timeWords(8, 55), true);
    for (const input of ['nyolc ötvenöt', 'nyolc óra ötvenöt', 'nyolc óra ötvenöt perc']) expect(write(input), input).toBe('correct');
    expect(write('nyolc ötvenhat')).toBe('wrong');
    const early = (input: string) => classifyQuantity(input, 'time', '8:05', timeWords(8, 5), true);
    expect(early('nyolc öt')).toBe('wrong');
    expect(early('nyolc óra öt perc')).toBe('correct');
  });

  it('allows each two independently before a noun when written, or anywhere when heard', () => {
    const write = (input: string) => classifyQuantity(input, 'time', '12:32', timeWords(12, 32), true);
    for (const input of [
      'tizenkét óra harminckét perc',
      'tizenkettő óra harminckettő perc',
      'tizenkét óra harminckettő perc',
      'tizenkettő óra harminckét perc',
      'tizenkettő harminckettő'
    ]) expect(write(input), input).toBe('correct');
    expect(write('tizenkét harminckét')).toBe('wrong');
    expect(classifyQuantity('tizenkét harminckettő', 'time', '12:32', timeWords(12, 32))).toBe('correct');
  });

  it('takes a full hour with or without its minutes, and midday or midnight for twelve', () => {
    for (const input of ['8', '8 óra', '8:00', '20:00', 'nyolc óra', 'húsz óra']) expect(classifyQuantity(input, 'time', '8:00', 'nyolc óra'), input).toBe('correct');
    for (const input of ['12:00', '0:00', 'két óra']) expect(classifyQuantity(input, 'time', '12:00', 'tizenkét óra'), input).toBe(input === 'két óra' ? 'wrong' : 'correct');
  });

  it('takes the other ways of writing quarters, short minutes, noon and midnight', () => {
    const time = (input: string, value: string, said: string) => classifyQuantity(input, 'time', value, said);
    for (const input of ['9 óra 2 perc', '9 óra 2', 'kilenc óra két perc']) expect(time(input, '9:02', 'kilenc óra két perc'), input).toBe('correct');
    expect(time('negyed 2', '1:15', 'negyed kettő')).toBe('correct');
    expect(time('háromnegyed 8', '7:45', 'háromnegyed nyolc')).toBe('correct');
    expect(time('fél 1', '12:30', 'fél egy')).toBe('correct');
    for (const input of ['dél', 'éjfél', 'nulla óra']) expect(time(input, '12:00', 'tizenkét óra'), input).toBe('correct');
    expect(time('nulla óra harminc perc', '12:30', 'fél egy')).toBe('correct');
    expect(time('nyolc', '8:00', 'nyolc óra')).toBe('correct');
    expect(classifyQuantity('12 ezer Ft', 'price', '12000', 'tizenkétezer forint')).toBe('correct');
  });

  it.each([
    ['200', 'kétszáz', 'ketszaz'],
    ['2', 'kettő', 'ketto'],
    ['22000', 'huszonkétezer', 'huszonketezer']
  ])('calls %s written without accents a missing accent', (value, said, input) =>
    expect(classifyQuantity(input, 'number', value, said)).toBe('accent')
  );

  it('knows a missing accent from a wrong number, and két from kettő', () => {
    expect(classifyQuantity('het', 'number', '7', 'hét')).toBe('accent');
    expect(classifyQuantity('hat', 'number', '7', 'hét')).toBe('wrong');
    expect(classifyQuantity('két', 'number', '2', 'kettő')).toBe('correct');
  });

  it('keeps két and kettő apart when the words are written', () => {
    const write = (input: string, of: 'number' | 'price' | 'time', value: string, said: string) => classifyQuantity(input, of, value, said, true);
    expect(write('két', 'number', '2', 'kettő')).toBe('wrong');
    expect(write('huszonkét', 'number', '22', 'huszonkettő')).toBe('wrong');
    expect(write('tizenkét', 'price', '12', 'tizenkét forint')).toBe('wrong');
    expect(write('tizenkettő', 'price', '12', 'tizenkét forint')).toBe('correct');
    expect(write('két forint', 'price', '2', 'két forint')).toBe('correct');
    expect(write('kettő óra', 'time', '2:00', 'két óra')).toBe('correct');
    expect(write('kettőszáz', 'number', '200', 'kétszáz')).toBe('wrong');
  });

  it.each([
    ['2', 'kettő', 'kettö'],
    ['22', 'huszonkettő', 'huszonkettö'],
    ['200', 'kétszáz', 'kétszaz']
  ])('calls a wrong accent in %s a missing accent, heard or written', (value, said, input) => {
    for (const wordsOnly of [false, true]) expect(classifyQuantity(input, 'number', value, said, wordsOnly)).toBe('accent');
  });

  it('does not take the digits back when the words are asked for', () => {
    expect(classifyQuantity('1500', 'price', '1500', 'ezerötszáz forint', true)).toBe('wrong');
    expect(classifyQuantity('ezerötszáz', 'price', '1500', 'ezerötszáz forint', true)).toBe('correct');
  });
});
