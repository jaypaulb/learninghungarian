import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { aiAvailable } from '#lib/server/ai/provider.ts';
import { getDb } from '#lib/server/db/index.ts';
import { lessons, contentBlocks, exerciseProgress, exercises, modules } from '#lib/server/db/schema.ts';
import { and, eq, asc, isNull } from 'drizzle-orm';
import { isSwitchedOff } from '#lib/features.ts';
import { contentTexts, courseTexts, lessonTitles, pageLanguage } from '#lib/server/i18n.ts';
import { topicsForLesson } from '#lib/server/grammar/topics.ts';
import { keepGoing } from '#lib/server/lessons/keep-going.ts';
import { isVerified } from '#lib/server/reviews/status.ts';
import { recordingSize } from '#lib/server/recording-size.ts';
import { touchLesson } from '#lib/server/progress/record-attempt.ts';

export const load: PageServerLoad = async (event) => {
  const { params, locals } = event;
  const db = getDb();
  const lesson = (await db.select().from(lessons).where(eq(lessons.id, params.lessonId)))[0];
  if (!lesson) throw error(404, 'Lesson not found');
  const [module] = await db
    .select({ tier: modules.tier, title: modules.title })
    .from(modules)
    .where(eq(modules.id, lesson.moduleId));
  if (locals.user) await touchLesson(locals.user.id, lesson.id);

  // Prev/next in curriculum order (tier, module position, lesson position) —
  // same ordering as /learn, so navigation never has to bounce back there.
  const ordered = await db
    .select({ id: lessons.id, title: lessons.title })
    .from(lessons)
    .innerJoin(modules, eq(modules.id, lessons.moduleId))
    .orderBy(asc(modules.tier), asc(modules.position), asc(lessons.position));
  const index = ordered.findIndex((l) => l.id === lesson.id);
  const prev = index > 0 ? ordered[index - 1] : null;
  const next = index >= 0 && index < ordered.length - 1 ? ordered[index + 1] : null;

  const blocks = await db
    .select()
    .from(contentBlocks)
    .where(eq(contentBlocks.lessonId, lesson.id))
    .orderBy(asc(contentBlocks.position));

  const exs = await db
    .select({ id: exercises.id, type: exercises.type, payload: exercises.payload })
    .from(exercises)
    .where(and(eq(exercises.lessonId, lesson.id), isNull(exercises.retiredAt)))
    .orderBy(asc(exercises.position));

  const answered = locals.user
    ? await db
        .select({ id: exercises.id })
        .from(exerciseProgress)
        .innerJoin(exercises, eq(exercises.id, exerciseProgress.exerciseId))
        .where(and(eq(exerciseProgress.userId, locals.user.id), eq(exercises.lessonId, lesson.id)))
    : [];

  const { lang } = locals;
  const texts = await contentTexts(lang, 'lessons', lesson.id);
  const course = await courseTexts(lang);
  const titled = await lessonTitles(lang);
  const objectives = texts?.list('objectives', lesson.objectives) ?? { texts: lesson.objectives };
  const moduleTitle = course(`modules[${lesson.moduleId}].title`, module.title);
  const { title, titleLang } = titled(lesson);

  return {
    ...(await pageLanguage(event)),
    // Whether the lesson has a translation, for TranslationNote.svelte. Each part says itself whether it is in it: `textLang`.
    translated: lang === 'en' || !!texts,
    answered: answered.map((a) => a.id),
    lesson: {
      id: lesson.id,
      title,
      titleLang,
      objectives: objectives.texts,
      objectivesLang: objectives.textLang,
      status: (await isVerified('lesson', lesson.id)) ? ('native_verified' as const) : lesson.status,
      minutes: lesson.estimatedMinutes,
      sources: lesson.sources
    },
    module: { ...module, title: moduleTitle.text, titleLang: moduleTitle.textLang },
    blocks: texts?.blocks(blocks) ?? blocks,
    exercises: texts?.exercises(exs) ?? exs,
    offline: { version: lesson.contentVersion, bytes: await recordingSize([blocks, exs]) },
    grammar: isSwitchedOff('/grammar') ? [] : await topicsForLesson(lesson.id),
    keepGoing: await keepGoing(lesson.links),
    explain: !!locals.user && (await aiAvailable('explain_mistake')),
    prev: prev && titled(prev),
    next: next && titled(next)
  };
};
