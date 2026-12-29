import { and, eq, isNull, ne } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { COURSE_LEVELS, LEVELS } from '$lib/placement';
import { question } from '$lib/content/question';
import { contentTypes } from '../../../scripts/content-types.mjs';
import { getDb } from './db';
import { dictEntries, exercises, lessons, sentenceLemmas } from './db/schema';
import { liveEntries } from './dict/live';
import { download } from './exports';

describe.skipIf(!process.env.DATABASE_URL)('text exports', () => {
  it('gives every published lesson exercise a printable question and answer', async () => {
    const items = await getDb().select({ type: exercises.type, payload: exercises.payload }).from(exercises)
      .innerJoin(lessons, eq(lessons.id, exercises.lessonId))
      .where(and(ne(lessons.status, 'draft'), isNull(exercises.retiredAt)));
    expect(new Set(items.map((item) => item.type)).size).toBe(9);
    for (const item of items) {
      const q = question(item);
      expect(q.prompt).toBeTruthy();
      expect(q.answer).toBeTruthy();
      expect(JSON.stringify(q)).not.toMatch(/\.mp3|\/audio\/|undefined/);
    }
  });

  for (const course of [true, false]) {
    for (const level of course ? COURSE_LEVELS : LEVELS) {
      const file = `anki/${course ? 'course-' : ''}${level}.txt`;
      it(`builds ${file} once with intact rows and credits`, async () => {
        const first = download(file);
        expect(download(file)).toBe(first);
        const body = (await first)!;
        const lines = body.trimEnd().split('\n');
        expect(lines).toEqual(expect.arrayContaining([
          '#separator:Tab', '#html:false', '#notetype:Basic', `#tags:Magyarul ${level}`,
          `#deck:Magyarul::${course ? 'Course' : 'Dictionary'}::${level}`
        ]));
        const width = course ? 3 : 6;
        expect(lines).toContain(course ? '#columns:Front\tBack\tLesson' :
          '#columns:Front\tBack\tPart of speech\tExample sentence\tExample translation\tCredit');
        const rows = lines.filter((l) => !l.startsWith('#')).map((l) => l.split('\t'));
        // The C1 lessons are not in the course yet.
        if (level !== 'C1') expect(rows.length).toBeGreaterThan(0);
        expect(rows.every((r) => r.length === width && r[0] && r[1])).toBe(true);
        if (course) {
          const { lessons: all } = contentTypes.find((t) => t.name === 'course')!.discover('content', { includeDrafts: false }) as { lessons: any[] };
          const cards = all.filter((l) => l.id.startsWith(level.toLowerCase() + '-')).flatMap((l) => l.srsItems.filter((c: any) => c.id.startsWith('vocab:')));
          expect(rows).toHaveLength(cards.length);
          expect(lines).toContain('#tags column:3');
          expect(body).toContain('All rights reserved');
          expect(body).not.toMatch(/CC BY|smoke-test/);
          expect(rows.every((r) => r[2].startsWith(level.toLowerCase() + '-'))).toBe(true);
          // The alphabet lesson has a card that no exercise references.
          if (level === 'A1') expect(rows.filter((r) => r[2] === 'a1-alphabet')).toHaveLength(3);
        } else {
          const words = await liveEntries(eq(dictEntries.level, level));
          expect(rows).toHaveLength(words.length);
          expect(rows.every((r) => r[5].includes('Wiktionary, CC BY-SA'))).toBe(true);
          if (level === 'A1') {
            expect(rows.some((r) => r[3])).toBe(true);
            const certain = await getDb().select().from(sentenceLemmas).where(eq(sentenceLemmas.certain, true)).limit(1);
            if (!certain.length) expect(rows.every((r) => !r[3] || r[3].startsWith('[Suggested match] '))).toBe(true);
          }
          expect(rows.every((r) => r[3] ? r[4] && r[5].split('tatoeba.org/en/sentences/show/').length === 3 : !r[4])).toBe(true);
        }
      });
    }
  }

  it('credits both texts in every example', async () => {
    const lines = (await download('examples.tsv'))!.trimEnd().split('\n').slice(2);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.split('\t').length === 3 &&
      l.match(/tatoeba.org, (CC BY 2.0 FR|CC0 1.0)/g)?.length === 2 &&
      l.match(/https:\/\/creativecommons.org\//g)?.length === 2)).toBe(true);
  });
});
