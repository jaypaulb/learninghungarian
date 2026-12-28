import { describe, it, expect } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// plain-JS module shared with the scripts
// @ts-ignore
import { contentTypes, loadSkills } from '../../../../scripts/content-types.mjs';

const discover = (dir: string) => contentTypes[0].discover(dir, { includeDrafts: false });

describe('skill tags', () => {
  it('are each taught by a published lesson of their level and trained by an exercise or a published drill', () => {
    const { modules, lessons, assessments } = discover('content');
    const tier = new Map(
      lessons.map((l: { id: string; moduleId: string }) => [l.id, modules.find((m: { id: string }) => m.id === l.moduleId).tier])
    );
    const drills = contentTypes.find((t: { name: string }) => t.name === 'drills')!.discover('content', { includeDrafts: false });
    const used = new Set([
      ...[...lessons, ...assessments].flatMap((d) =>
        d.exercises.flatMap((e: { skills?: string[] }) => e.skills ?? d.defaultSkills ?? [])
      ),
      ...drills.map((d: { skill: string }) => d.skill)
    ]);
    for (const skill of loadSkills('content')) {
      expect(tier.get(skill.lesson), skill.id).toBe(skill.level);
      expect(used, skill.id).toContain(skill.id);
    }
  });

  it.each([
    ['acusative', /unknown skill tag "acusative"/],
    ['""', /defaultSkills/]
  ])('rejects the tag %s', (tag, message) => {
    const dir = mkdtempSync(join(tmpdir(), 'content-skill-'));
    cpSync('content', dir, { recursive: true });
    const lesson = join(dir, 'A1/everyday/accusative.yaml');
    writeFileSync(lesson, readFileSync(lesson, 'utf8').replace('defaultSkills: [accusative]', `defaultSkills: [${tag}]`));
    expect(() => discover(dir)).toThrow(message);
  });
});
