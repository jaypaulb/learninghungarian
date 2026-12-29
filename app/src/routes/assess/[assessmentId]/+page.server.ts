import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { aiAvailable } from '#lib/server/ai/provider.ts';
import { contentTexts, pageLanguage } from '#lib/server/i18n.ts';
import { getDb } from '#lib/server/db/index.ts';
import { assessments, exercises } from '#lib/server/db/schema.ts';
import { and, eq, asc, isNull } from 'drizzle-orm';

export const load: PageServerLoad = async (event) => {
  const { params, locals } = event;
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

  const texts = await contentTexts(locals.lang, 'assessments', assessment.id);
  const text = (field: string, en: string) => texts?.text(field, en) ?? { text: en };
  return {
    ...(await pageLanguage(event)),
    // Whether it has a translation, for TranslationNote.svelte. Each part says itself whether it is in it: `textLang`.
    translated: locals.lang === 'en' || !!texts,
    assessment: {
      id: assessment.id,
      tier: assessment.tier,
      title: text('title', assessment.title),
      description: assessment.description ? text('description', assessment.description) : null
    },
    exercises: texts?.exercises(exs) ?? exs,
    explain: !!locals.user && (await aiAvailable('explain_mistake'))
  };
};
