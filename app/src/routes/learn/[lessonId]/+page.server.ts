import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { aiAvailable } from '$lib/server/ai/provider';
import { getDb } from '$lib/server/db';
import { lessons, contentBlocks, exerciseProgress, exercises, modules } from '$lib/server/db/schema';
import { and, eq, asc, isNull } from 'drizzle-orm';
import { isSwitchedOff } from '$lib/features';
import { topicsForLesson } from '$lib/server/grammar/topics';
import { keepGoing } from '$lib/server/lessons/keep-going';
import { isVerified } from '$lib/server/reviews/status';
import { recordingSize } from '$lib/server/recording-size';
import { touchLesson } from '$lib/server/progress/record-attempt';

export const load: PageServerLoad = async ({ params, locals }) => {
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

  return {
    answered: answered.map((a) => a.id),
    lesson: {
      id: lesson.id,
      title: lesson.title,
      objectives: lesson.objectives,
      status: (await isVerified('lesson', lesson.id)) ? ('native_verified' as const) : lesson.status,
      minutes: lesson.estimatedMinutes,
      sources: lesson.sources
    },
    module,
    blocks,
    exercises: exs,
    offline: { version: lesson.contentVersion, bytes: await recordingSize([blocks, exs]) },
    grammar: isSwitchedOff('/grammar') ? [] : await topicsForLesson(lesson.id),
    keepGoing: await keepGoing(lesson.links),
    explain: !!locals.user && (await aiAvailable('explain_mistake')),
    prev,
    next
  };
};
