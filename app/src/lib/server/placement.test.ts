import { describe, expect, it } from 'vitest';
import { exerciseSchema } from '../../../scripts/content-schema.mjs';
import { loadSkills, loadYaml } from '../../../scripts/content-types.mjs';
import { LEVELS } from '#lib/placement.ts';
import { CAN_DO, PLACEMENT_ITEMS } from './placement';

const skills = new Set(loadSkills('content').map((s) => s.id));
const lessonIds = new Set(
  (await import('node:fs'))
    .readdirSync('content', { recursive: true, encoding: 'utf8' })
    .filter((f) => /^[ABC][12]\/[^/]+\/[^_][^/]*\.yaml$/.test(f))
    .map((f) => loadYaml(`content/${f}`))
    .filter((l) => l.status !== 'draft')
    .map((l) => l.id as string)
);

describe('placement.yaml', () => {
  it('has 12 items per level, each with its own id', () => {
    for (const level of LEVELS) expect(PLACEMENT_ITEMS.filter((i) => i.level === level)).toHaveLength(12);
    expect(new Set(PLACEMENT_ITEMS.map((i) => i.id)).size).toBe(48);
  });

  it('every item is a valid exercise with a known skill and one right answer', () => {
    for (const item of PLACEMENT_ITEMS) {
      expect(exerciseSchema.safeParse(item).success, item.id).toBe(true);
      expect(['mcq', 'dropdown', 'fill_blank'], item.id).toContain(item.type);
      expect(item.skills.length, item.id).toBeGreaterThan(0);
      for (const tag of item.skills) expect(skills, item.id).toContain(tag);
      const p = item.payload as { prompt: string; options?: string[]; correct?: string; correctIndex?: number };
      if (item.type !== 'mcq') expect(p.prompt.split('___'), item.id).toHaveLength(2);
      if (p.options) expect(new Set(p.options).size, item.id).toBe(p.options.length);
      if (item.type === 'dropdown') expect(p.options!, item.id).toContain(p.correct);
      if (item.type === 'mcq') expect(p.options![p.correctIndex!], item.id).toBeDefined();
    }
  });
});

describe('can-do.yaml', () => {
  it('has eight to ten statements per level, linked to published lessons', () => {
    expect(CAN_DO.map((l) => l.level)).toEqual([...LEVELS]);
    const ids = CAN_DO.flatMap((l) => l.statements.map((s) => s.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const { level, statements } of CAN_DO) {
      expect(statements.length, level).toBeGreaterThanOrEqual(8);
      expect(statements.length, level).toBeLessThanOrEqual(10);
      for (const s of statements) {
        expect(s.lessons.length, s.id).toBeGreaterThan(0);
        for (const id of s.lessons) expect(lessonIds, s.id).toContain(id);
      }
    }
  });
});
