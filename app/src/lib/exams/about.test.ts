import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ABOUT_PAGES } from './about';
import { CHECKED } from './labels';
import { ECL_DATES } from './plan';

const read = (name: string) => readFileSync(new URL(`../../../../docs/exams/${name}.md`, import.meta.url), 'utf8');

test('every statement cites a claim that claims.md has, and the date is the file’s', () => {
  const claims = read('claims');
  const numbers = new Set([...claims.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1])));
  expect(claims).toContain(`Last checked: ${CHECKED}`);
  for (const page of ABOUT_PAGES) {
    expect(page.links.length, page.slug).toBeGreaterThan(0);
    for (const { claims: cited, text } of page.sections.flatMap((s) => s.statements)) {
      expect(cited.length, text).toBeGreaterThan(0);
      for (const n of cited) expect(numbers, text).toContain(n);
    }
  }
});

test('the ECL dates are those of ecl.md', () => {
  const ecl = read('ecl');
  const [a, b] = [['11 June', '19 November'], ['12 June', '20 November']];
  expect(ecl).toContain(`Reading, writing, listening: A2 and B1 | ${a[0]} | ${a[1]} |`);
  expect(ecl).toContain(`Reading, writing, listening: B2 | ${b[0]} | ${b[1]} |`);
  expect(ECL_DATES.map((d) => `${d.date} ${d.levels.join(',')}`)).toEqual([
    '2027-06-11 A2,B1',
    '2027-06-12 B2',
    '2027-11-19 A2,B1',
    '2027-11-20 B2'
  ]);
});

test('the date and the residence condition are said in full, as claims.md says them', () => {
  const [which] = ABOUT_PAGES;
  const text = which.sections.flatMap((s) => s.statements.map((t) => t.text)).join(' ');
  expect(text).toContain('Since 1 January 2025, applicants for these cards');
  const residence = 'three years of continuous residence in Hungary before applying';
  expect(text).toContain(residence);
  expect(read('claims')).toContain(residence);
});
