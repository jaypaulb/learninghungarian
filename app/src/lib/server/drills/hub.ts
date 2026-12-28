import { and, asc, eq, isNull } from 'drizzle-orm';
import { parse } from 'yaml';
import skillsYaml from '../../../../content/skills.yaml?raw';
import { getDb } from '$lib/server/db';
import { drills, userSkillState } from '$lib/server/db/schema';
import { weakest } from '$lib/server/progress/skills';

const SKILL_NAMES = new Map((parse(skillsYaml) as { id: string; name: string }[]).map((s) => [s.id, s.name]));

const card = { id: drills.id, title: drills.title, skill: drills.skill, level: drills.level, status: drills.status };

/** Every drill that is not retired, by level, with this learner's score for its skill (0 to 1; null before the first answer). */
export async function listDrills(userId: string | null) {
  const db = getDb();
  const rows = await db.select(card).from(drills).where(isNull(drills.retiredAt)).orderBy(asc(drills.level), asc(drills.title), asc(drills.id));
  const states = userId ? await db.select().from(userSkillState).where(eq(userSkillState.userId, userId)) : [];
  const scores = new Map(states.map((s) => [s.tag, s.score]));
  return rows.map((d) => ({ ...d, skillName: SKILL_NAMES.get(d.skill) ?? d.skill, score: scores.get(d.skill) ?? null }));
}

/** One drill for each of the learner's three weakest skills that has one, weakest first. */
export async function suggestedDrills(userId: string): Promise<{ id: string; title: string }[]> {
  const [skills, all] = [await weakest(userId, 3), await listDrills(null)];
  return skills.flatMap((skill) => all.find((d) => d.skill === skill) ?? []);
}

export async function getDrill(id: string) {
  const [drill] = await getDb().select(card).from(drills).where(and(eq(drills.id, id), isNull(drills.retiredAt)));
  return drill && { ...drill, skillName: SKILL_NAMES.get(drill.skill) ?? drill.skill };
}
