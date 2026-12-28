// Writes the "by ear" drills: content/drills/{numbers,big-numbers,prices,times,dates}.yaml.
// A1 teaches 0 to 100, so larger numbers and prices (the A2 shopping lesson) are A2.
//   node scripts/gen-quantity-drills.mjs
// The bank is fixed (a seeded generator), and the words come from src/lib/engine/numbers-hu.ts.
// Refs are made of the values, so never change one that has been released; bump VERSION on any change.
import { writeFileSync } from 'node:fs';
import { stringify } from 'yaml';
// @ts-ignore: Node strips the types itself; the type check does not allow a .ts path
import { MONTHS, dateWords, numberToWords, priceWords, timeWords } from '../src/lib/engine/numbers-hu.ts';

const VERSION = 1;
const PROVENANCE = { authoredBy: 'claude-sonnet-5-6', validatedBy: 'codex (OpenAI)', validatedOn: '2026-12-28', moeVerdict: 'pass: the Hungarian; the answer-judging findings were fixed' };

let seed = 150; // the issue number
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const between = (/** @type {number} */ lo, /** @type {number} */ hi) => lo + Math.floor(random() * (hi - lo + 1));

/** `start` filled up with fresh values from `next` until there are `size`. */
function fill(/** @type {number[]} */ start, /** @type {number} */ size, /** @type {() => number} */ next) {
  const set = new Set(start);
  while (set.size < size) set.add(next());
  return [...set].sort((a, b) => a - b);
}

// 120: 80 up to 100, 24 round hundreds and thousands, 16 arbitrary ones
const small = fill([...Array(21).keys(), 21, 22, 29, 30, 32, 40, 50, 60, 70, 80, 90, 100], 80, () => between(23, 99));
const round = fill([200, 1000, 2000, 3000, 10_000, 100_000], 24, () => (random() < 0.6 ? between(1, 9) * 100 : between(2, 500) * 1000));
const any = fill([101, 222, 1990, 2001, 2026, 12_500], 16, () => between(101, random() < 0.5 ? 9999 : 999_999));
const numbers = fill([...small, ...round, ...any], 120, () => between(101, 999_999));

// 60 prices: what is paid in a shop ends in 0 or 5
const prices = fill([2 * 5, 20, 100, 200, 500, 990, 1000, 1200, 1500, 2000, 2500, 12_000], 60, () => {
  const kind = random();
  return kind < 0.4 ? between(1, 99) * 10 + 5 * between(0, 1) : kind < 0.85 ? between(10, 99) * 100 + 90 * between(0, 1) : between(10, 150) * 1000;
});

// 60 times: every quarter of the 12 hours, and one other minute for each hour
const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES = [5, 10, 20, 25, 35, 40, 50, 55, 2, 12, 22, 32];
const times = HOURS.flatMap((h, i) => [0, 15, 30, 45, MINUTES[i]].map((m) => [h, m]));

// 40 dates: the national holidays and the awkward endings, then others
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const dates = fill(
  [101, 315, 501, 820, 1023, 1101, 1206, 1224, 1225, 1226, 1231, 102, 202, 303, 404, 505, 606, 707, 808, 909, 1010, 1111, 1212, 120, 621, 713, 730],
  40,
  () => {
    const month = between(1, 12);
    return month * 100 + between(1, DAYS[month - 1]);
  }
);
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dateEn = (/** @type {number} */ d) => `${d % 100} ${EN_MONTHS[Math.floor(d / 100) - 1]}`;

/** Three wrong dates that are close to the right one when heard: another day, another month, the teens/tens twin. */
function dateOptions(/** @type {number} */ d) {
  const month = Math.floor(d / 100);
  const day = d % 100;
  const fits = (/** @type {number} */ m, /** @type {number} */ x) => x >= 1 && x <= DAYS[m - 1];
  const twin = [day + 10, day - 10, day + 1, day - 1].find((x) => fits(month, x));
  // the months next to it first, then the others (a 31st has few)
  const other = [1, 11, 2, 10, 3, 9, 4].map((step) => ((month - 1 + step) % 12) + 1).find((m) => fits(m, day));
  const near = [day + 2, day - 2, day + 3].find((x) => fits(month, x) && x !== twin);
  return [d, month * 100 + twin, other * 100 + day, month * 100 + near].map(dateEn);
}

// As Hungarian writes it: 8600, but 12 500 (a comma would be a decimal point).
const money = (/** @type {number} */ n) => (n < 10_000 ? String(n) : String(n).replace(/\B(?=(\d{3})+$)/g, ' '));
/** Every other item is read by the second voice. */
const items = (/** @type {any[]} */ list) => list.map((item, i) => ({ ...item, voice: i % 2 ? 'm' : 'n' }));

// voices go by the place in the whole list, which the split below keeps
const numberItems = items(numbers.map((n) => ({ hu: numberToWords(n), en: String(n), value: String(n) })));

const DRILLS = [
  {
    file: 'numbers',
    title: 'Numbers by ear',
    level: 'A1',
    of: 'number',
    items: numberItems.filter((i) => Number(i.value) <= 100)
  },
  {
    file: 'big-numbers',
    title: 'Big numbers by ear',
    level: 'A2',
    of: 'number',
    items: numberItems.filter((i) => Number(i.value) > 100)
  },
  {
    file: 'prices',
    title: 'Prices by ear',
    level: 'A2',
    of: 'price',
    items: items(prices.map((n) => ({ hu: priceWords(n), en: `${money(n)} Ft`, value: String(n) })))
  },
  {
    file: 'times',
    title: 'Clock times by ear',
    level: 'A2',
    of: 'time',
    items: items(
      times.map(([h, m]) => {
        const at = `${h}:${String(m).padStart(2, '0')}`;
        return { hu: timeWords(h, m), en: at, value: at };
      })
    )
  },
  {
    file: 'dates',
    title: 'Dates by ear',
    level: 'A2',
    of: 'date',
    items: items(
      dates.map((d) => ({
        hu: dateWords(Math.floor(d / 100), d % 100),
        en: dateEn(d),
        value: `${String(Math.floor(d / 100)).padStart(2, '0')}-${String(d % 100).padStart(2, '0')}`,
        options: dateOptions(d),
        answer: dateEn(d)
      }))
    )
  }
];

if (MONTHS.length !== EN_MONTHS.length) throw new Error('months');

for (const { file, title, level, of, items } of DRILLS) {
  const drill = {
    id: `drill-${file}-by-ear`,
    title,
    skill: 'numbers',
    level,
    version: VERSION,
    status: Object.keys(PROVENANCE).length ? 'reviewed' : 'draft',
    sources: [
      'A magyar helyesírás szabályai, 12th edition (AkH 12), §291 (writing numbers in words) and §295 (dates)',
      'Rounds, Carol: Hungarian — An Essential Grammar (Routledge, 2nd ed.), §3.1 (cardinal numbers) and time expressions'
    ],
    ...(Object.keys(PROVENANCE).length && { provenance: PROVENANCE }),
    frames: [{ id: 'bank', ask: 'listen', of, write: true, items }]
  };
  writeFileSync(
    new URL(`../content/drills/${file}.yaml`, import.meta.url),
    `# Written by scripts/gen-quantity-drills.mjs. Change the script, not this file.\n${stringify(drill, { lineWidth: 0 })}`
  );
  console.log(`${file}: ${items.length} items`);
}
