import { and, asc, eq, isNotNull, ne, isNull } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { conversationAvailable } from '#lib/server/ai/conversation.ts';
import { conversationSessions, exercises, lessons, modules, scenarios } from '#lib/server/db/schema.ts';

export const load: PageServerLoad = async ({ locals }) => {
  const db = getDb();
  const [list, on, done] = await Promise.all([
    db
      .select({ id: scenarios.id, title: scenarios.title, level: scenarios.level, setting: scenarios.setting, goals: scenarios.goals })
      .from(scenarios)
      .orderBy(asc(scenarios.level), asc(scenarios.title)),
    conversationAvailable(),
    locals.user
      ? db
          .selectDistinct({ id: conversationSessions.scenarioId })
          .from(conversationSessions)
          .where(and(eq(conversationSessions.userId, locals.user.id), isNotNull(conversationSessions.finishedAt)))
      : []
  ]);
  // With the AI off, the written dialogues of the course are the practice on offer.
  const dialogues = on
    ? []
    : await db
        .selectDistinct({ id: lessons.id, title: lessons.title, level: modules.tier })
        .from(exercises)
        .innerJoin(lessons, eq(lessons.id, exercises.lessonId))
        .innerJoin(modules, eq(modules.id, lessons.moduleId))
        .where(and(eq(exercises.type, 'dialogue'), ne(lessons.status, 'draft'), isNull(exercises.retiredAt)))
        .orderBy(asc(modules.tier), asc(lessons.title));
  return { scenarios: list, aiAvailable: on, done: done.map((d) => d.id), dialogues };
};
