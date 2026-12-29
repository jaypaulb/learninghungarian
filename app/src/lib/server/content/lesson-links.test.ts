import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { checkLessonLinks, contentTypes } from '../../../../scripts/content-types.mjs';
import { lessonLinksSchema } from '../../../../scripts/content-schema.mjs';

const item = (id: string, status = 'reviewed', retired = false) => ({ id, status, retired });
const docs = {
  stories: [item('fish'), item('half-done', 'draft')],
  grammar: [item('object'), item('gone', 'reviewed', true)],
  drills: [item('drill-object')],
  scenarios: [item('coffee')]
};
const lesson = (links: Record<string, string[]>, status = 'reviewed') => [{ file: 'lesson.yaml', status, links }];

describe('the links of a lesson', () => {
  it('may name what is published', () => {
    const links = { stories: ['fish'], grammar: ['object'], drills: ['drill-object'], scenarios: ['coffee'] };
    expect(() => checkLessonLinks(lesson(links), docs)).not.toThrow();
  });

  it.each(['stories', 'grammar', 'drills', 'scenarios'])('are refused for an unknown id in %s', (kind) => {
    expect(() => checkLessonLinks(lesson({ [kind]: ['nowhere'] }), docs)).toThrow(`lesson.yaml: links.${kind}: there is no "nowhere"`);
  });

  it.each([
    ['stories', 'half-done'],
    ['grammar', 'gone']
  ])('are refused for %s that are not published, unless the lesson is a draft', (kind, id) => {
    expect(() => checkLessonLinks(lesson({ [kind]: [id] }), docs)).toThrow(`links.${kind}: "${id}" is not published`);
    expect(() => checkLessonLinks(lesson({ [kind]: [id] }, 'draft'), docs)).not.toThrow();
  });

  it.each(['hear', 'same'])('are refused for a drill with a "%s" frame, which may still be closed', (ask) => {
    const drills = [{ ...item('drill-sounds'), frames: [{ ask: 'choose' }, { ask }] }];
    expect(() => checkLessonLinks(lesson({ drills: ['drill-sounds'] }), { ...docs, drills })).toThrow('"drill-sounds" is a drill of sound pairs');
  });

  it.each([{ story: ['fish'] }, { stories: ['fish', 'fish'] }, { stories: [] }, { stories: 'fish' }])('are refused by the schema: %j', (links) => {
    expect(lessonLinksSchema.safeParse(links).success).toBe(false);
  });

  it('hold where drafts are not imported', () => {
    const found = Object.fromEntries(contentTypes.map((t) => [t.name, t.discover('content', { includeDrafts: false })]));
    expect(() => checkLessonLinks(found.course.lessons, found)).not.toThrow();
  });

  it('lead on from every published lesson, as docs/lesson-links.md records, and each has something to say aloud', () => {
    const { lessons } = contentTypes.find((t) => t.name === 'course')!.discover('content', { includeDrafts: false }) as { lessons: any[] };
    const rows = readFileSync('../docs/lesson-links.md', 'utf8').split('\n');
    expect(lessons.length).toBeGreaterThan(50);
    for (const { id, links, exercises } of lessons) {
      const needs = /^(b2|c1)-/.test(id) ? ['grammar', 'drills'] : ['stories', 'grammar', 'drills'];
      expect(Object.keys(links), id).toEqual(expect.arrayContaining(needs));
      expect(exercises.map((e: any) => e.type), id).toContain('speaking');
      const recorded = [...(rows.find((r) => r.startsWith(`| \`${id}\` |`)) ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      expect(recorded.sort(), id).toEqual([id, ...Object.values(links).flat()].sort());
    }
  });
});
