import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { parse } from 'yaml';
import skillsYaml from '../../../../content/skills.yaml?raw';
import { getDb } from '#lib/server/db/index.ts';
import { drills, userSkillState } from '#lib/server/db/schema.ts';
import { weakest } from '#lib/server/progress/skills.ts';
import { drillItems, SOUND_ASKS } from './items';

const SKILL_NAMES = new Map((parse(skillsYaml) as { id: string; name: string }[]).map((s) => [s.id, s.name]));

/** Whether the drill plays sound pairs, which are asked only once native listeners have confirmed the clips. */
const sounds = sql<boolean>`exists (select 1 from drill_frames f where f.drill_id = drills.id and f.frame->>'ask' in ${SOUND_ASKS})`;
const card = { id: drills.id, title: drills.title, skill: drills.skill, level: drills.level, status: drills.status, sounds };

/** A sound drill without a single pair that may be asked yet. */
const beingChecked = async (d: { id: string; sounds: boolean }) => d.sounds && (await drillItems(d.id)).length === 0;

/** Every drill that is not retired, by level, with this learner's score for its skill (0 to 1; null before the first answer). */
export async function listDrills(userId: string | null) {
  const db = getDb();
  const rows = await db.select(card).from(drills).where(isNull(drills.retiredAt)).orderBy(asc(drills.level), asc(drills.title), asc(drills.id));
  const states = userId ? await db.select().from(userSkillState).where(eq(userSkillState.userId, userId)) : [];
  const scores = new Map(states.map((s) => [s.tag, s.score]));
  const checking = new Set<string>();
  for (const d of rows) if (await beingChecked(d)) checking.add(d.id);
  return rows.map((d) => ({ ...d, skillName: SKILL_NAMES.get(d.skill) ?? d.skill, score: scores.get(d.skill) ?? null, checking: checking.has(d.id) }));
}

/** One drill for each of the learner's three weakest skills that has one, weakest first. */
export async function suggestedDrills(userId: string): Promise<{ id: string; title: string }[]> {
  const skills = await weakest(userId, 3);
  if (!skills.length) return [];
  const all = await listDrills(null);
  return skills.flatMap((skill) => all.find((d) => d.skill === skill && !d.checking) ?? []);
}

export async function getDrill(id: string) {
  const [drill] = await getDb().select(card).from(drills).where(and(eq(drills.id, id), isNull(drills.retiredAt)));
  return drill && { ...drill, skillName: SKILL_NAMES.get(drill.skill) ?? drill.skill };
}
