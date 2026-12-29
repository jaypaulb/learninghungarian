/**
 * Hungarian numbers, prices, clock times and dates: how each is said, and which typed answers mean it.
 * Pure and client-safe. Node imports it directly (types only stripped), so no enums or path aliases.
 */
import { classifyAnswer, normalize, type AnswerClass } from './validate.ts';

export const QUANTITY_KINDS = ['number', 'price', 'time', 'date'] as const;
export type QuantityKind = (typeof QUANTITY_KINDS)[number];

const UNITS = ['', 'egy', 'kettő', 'három', 'négy', 'öt', 'hat', 'hét', 'nyolc', 'kilenc'];
const TENS = ['', 'tíz', 'húsz', 'harminc', 'negyven', 'ötven', 'hatvan', 'hetven', 'nyolcvan', 'kilencven'];

function underThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const tens = Math.floor(n / 10) % 10;
  const units = n % 10;
  // 2 is "két" before száz; 1 is left out
  const hundred = hundreds ? `${hundreds === 1 ? '' : hundreds === 2 ? 'két' : UNITS[hundreds]}száz` : '';
  const ten = units && tens === 1 ? 'tizen' : units && tens === 2 ? 'huszon' : TENS[tens];
  return hundred + ten + UNITS[units];
}

/**
 * The cardinal from 0 to 999,999,999, as it stands alone ("kettő"). Spelled by AkH 12 §291 a: one word up to
 * 2000, and above that a hyphen between the groups of three digits (kétezer-egy, but kétezer).
 */
export function numberToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999) throw new RangeError(`numberToWords: ${n} is not 0 to 999999999`);
  if (n === 0) return 'nulla';
  const millions = Math.floor(n / 1_000_000);
  if (millions) {
    const rest = n % 1_000_000;
    return `${attributive(underThousand(millions))}millió${rest ? `-${numberToWords(rest)}` : ''}`;
  }
  const thousands = Math.floor(n / 1000);
  const rest = underThousand(n % 1000);
  if (!thousands) return rest;
  const head = `${thousands === 1 ? '' : attributive(underThousand(thousands))}ezer`;
  return head + (rest && n > 2000 ? '-' : '') + rest;
}

let small: Map<string, number> | undefined;

/** The number a cardinal spells, in the form it has alone or before a noun; null for any other word. */
export function numberValue(word: string): number | null {
  if (!small) {
    small = new Map();
    for (let n = 0; n < 1000; n++) {
      const words = numberToWords(n);
      small.set(words, n).set(attributive(words), n);
    }
  }
  const split = /^(?:(.+?)millió-?)?(?:(.*?)(ezer)-?)?(.*)$/.exec(word);
  if (!split) return null;
  const [, millions, thousands, ezer, rest] = split;
  const part = (w: string | undefined, none: number) => (w ? (small!.get(w) ?? NaN) : none);
  const n = part(millions, 0) * 1_000_000 + (ezer ? part(thousands, 1) * 1000 : 0) + part(rest, 0);
  // Only what numberToWords itself would write: it decides the hyphens and what is left out.
  if (!word || !(n >= 0 && n <= 999_999_999)) return null;
  const said = numberToWords(n);
  return word === said || word === attributive(said) ? n : null;
}

/** The form before a noun: a final "kettő" becomes "két" (két forint, tizenkét óra). */
function attributive(words: string): string {
  return words.replace(/kettő$/, 'két');
}

const UNIT_ORDINALS = ['', 'egyedik', 'kettedik', 'harmadik', 'negyedik', 'ötödik', 'hatodik', 'hetedik', 'nyolcadik', 'kilencedik'];
const TEN_ORDINALS = ['', 'tizedik', 'huszadik', 'harmincadik', 'negyvenedik', 'ötvenedik', 'hatvanadik', 'hetvenedik', 'nyolcvanadik', 'kilencvenedik'];

/** The ordinal from 1 to 99, the numbers of dates and floors. */
export function ordinal(n: number): string {
  if (n <= 2) return n === 1 ? 'első' : 'második';
  const [stem, form] = n % 10 ? [UNITS[n % 10], UNIT_ORDINALS[n % 10]] : [TENS[n / 10], TEN_ORDINALS[n / 10]];
  return numberToWords(n).slice(0, -stem.length) + form;
}

export const priceWords = (forints: number) => `${attributive(numberToWords(forints))} forint`;

/**
 * A time on the 12-hour clock as people say it. Quarters count towards the next hour
 * (7:15 negyed nyolc, 7:30 fél nyolc, 7:45 háromnegyed nyolc); other minutes are "óra ... perc".
 */
export function timeWords(hour: number, minute: number): string {
  if (!(hour >= 1 && hour <= 12 && minute >= 0 && minute <= 59)) throw new RangeError(`timeWords: ${hour}:${minute}`);
  const hours = `${attributive(numberToWords(hour))} óra`;
  if (minute === 0) return hours;
  const quarter = ({ 15: 'negyed', 30: 'fél', 45: 'háromnegyed' } as Record<number, string>)[minute];
  if (quarter) return `${quarter} ${numberToWords((hour % 12) + 1)}`;
  return `${hours} ${attributive(numberToWords(minute))} perc`;
}

export const MONTHS = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];

/** A date on its own, as on a calendar: március tizenötödike. */
export function dateWords(month: number, day: number): string {
  if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) throw new RangeError(`dateWords: ${month}-${day}`);
  const nth = ordinal(day);
  const ending = day === 1 ? 'elseje' : nth + (/[ao]dik$/.test(nth) ? 'a' : 'e');
  return `${MONTHS[month - 1]} ${ending}`;
}

// ---- what counts as the same answer (docs/content-authoring.md, "Drills") ----

/** Spelling that says the same: spaces and hyphens, "egyezer" for "ezer". Accents stay, to be told apart. */
const loose = (s: string) =>
  normalize(s)
    .replace(/[\s-]/g, '')
    .replace(/^egy(?=száz|szaz|ezer)/, '');

/**
 * The két/kettő forms of an expected answer. Heard, either will do anywhere. Written, "két" is right
 * only before a noun, where "kettő" may stand too (A1, numbers); alone it is "kettő".
 */
function twos(w: string, written: boolean): string[] {
  const [first, ...rest] = w.split(written ? /(?:két|kettő)(?= (?:óra|perc|forint))/ : /két|kettő/);
  let forms = [first];
  for (const part of rest) forms = forms.flatMap((prefix) => [prefix + 'két' + part, prefix + 'kettő' + part]);
  return forms;
}

/** 1500, 1 500, 1.500, 1,500 or 12 ezer; null if it is not a whole number written like that. */
function digits(s: string): number | null {
  const thousands = /^(\d{1,3}) ?ezer$/.exec(s);
  if (thousands) return Number(thousands[1]) * 1000;
  return /^(\d+|\d{1,3}([ .,]\d{3})+)$/.test(s) ? Number(s.replace(/[ .,]/g, '')) : null;
}

const QUARTERS: Record<string, number> = { negyed: 15, fél: 30, háromnegyed: 45 };

function isTime(input: string, hour: number, minute: number): boolean {
  const match = (h: string, m: string | number = 0) =>
    // What is heard says neither morning nor evening, so both are right.
    Number(h) < 24 && Number(h) % 12 === hour % 12 && Number(m) === minute;
  // fél 8 is 7:30: the quarters count towards the next hour
  const quarter = /^(negyed|fél|háromnegyed) ?(\d{1,2})$/.exec(input);
  if (quarter) return Number(quarter[2]) <= 24 && match(String((Number(quarter[2]) + 23) % 24), QUARTERS[quarter[1]]);
  const m =
    /^(\d{1,2})\s*[:.h]\s*(\d{2})$/.exec(input) ?? // 7:30, 7.30, 7h30
    /^(\d{1,2}) ?(\d{2})$/.exec(input) ?? // 7 30, 730, 0730
    /^(\d{1,2}) ?óra(?: ?(\d{1,2})(?: ?perc)?)?$/.exec(input) ?? // 7 óra 5 perc, 8 óra
    /^(\d{1,2})$/.exec(input); // 8
  return !!m && match(m[1], m[2]);
}

/** Every wording of the value that is right: the everyday one and, for a time, the others. */
function wordings(of: QuantityKind, value: string, said: string): string[] {
  // without "forint" no noun follows, so a final "két" is "kettő" again
  if (of === 'price') return [said, said.replace(/ forint$/, '').replace(/két$/, 'kettő')];
  if (of !== 'time') return [said];
  const [hour, minute] = value.split(':').map(Number);
  const twelve = hour % 12 === 0;
  return [
    said,
    ...(twelve && !minute ? ['dél', 'éjfél'] : []),
    ...[hour % 12 || 12, (hour % 12) + 12, ...(twelve ? [0] : [])].flatMap((h) => {
      const hourWord = numberToWords(h);
      const hours = `${attributive(hourWord)} óra`;
      if (!minute) return [hours, hourWord];
      const minutes = numberToWords(minute);
      // the two numbers alone only from ten minutes on: "nyolc öt" is not how 8:05 is read out
      return [...(minute >= 10 ? [`${hourWord} ${minutes}`] : []), `${hours} ${minutes}`, `${hours} ${attributive(minutes)} perc`];
    })
  ];
}

/**
 * Judge a typed answer for a quantity. `value` is digits ("1500", "7:30"), `said` the words the
 * learner heard or was asked for. With `wordsOnly` the digits are the question, so they are no answer.
 */
export function classifyQuantity(input: string, of: QuantityKind, value: string, said: string, wordsOnly = false): AnswerClass {
  const typed = normalize(input)
    .replace(/[.,](-|00)(?=$| )/, '') // "1500,- Ft", "1500,00 Ft"
    .trim();
  if (!wordsOnly) {
    if (of === 'number' && digits(typed) === Number(value)) return 'correct';
    if (of === 'price' && digits(typed.replace(/\s*(ft|huf|forint)$/, '')) === Number(value)) return 'correct';
    if (of === 'time') {
      const [hour, minute] = value.split(':').map(Number);
      if (isTime(typed, hour, minute)) return 'correct';
    }
  }
  const mine = loose(of === 'price' ? typed.replace(/\s*(ft|huf)$/, ' forint') : typed);
  const results = wordings(of, value, said)
    .flatMap((w) => twos(w, wordsOnly))
    .map((w) => classifyAnswer(mine, loose(w)));
  return results.includes('correct') ? 'correct' : results.includes('accent') ? 'accent' : 'wrong';
}
