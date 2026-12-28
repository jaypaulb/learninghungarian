import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { aiAvailable } from '$lib/server/ai/provider';
import { getDb } from '$lib/server/db';
import { assessments, exercises } from '$lib/server/db/schema';
import { and, eq, asc, isNull } from 'drizzle-orm';

export const load: PageServerLoad = async ({ params, locals }) => {
  const db = getDb();
  const assessment = (
    await db.select().from(assessments).where(eq(assessments.id, params.assessmentId))
  )[0];
  if (!assessment) throw error(404, 'Assessment not found');

  const exs = await db
    .select({ id: exercises.id, type: exercises.type, payload: exercises.payload })
    .from(exercises)
    .where(and(eq(exercises.assessmentId, assessment.id), isNull(exercises.retiredAt)))
    .orderBy(asc(exercises.position));

  return {
    assessment: { id: assessment.id, tier: assessment.tier, title: assessment.title, description: assessment.description },
    exercises: exs,
    explain: !!locals.user && (await aiAvailable('explain_mistake'))
  };
};
