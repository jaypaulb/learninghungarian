import { error } from '@sveltejs/kit';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { conversationSessions } from '#lib/server/db/schema.ts';
import { conversationAvailable, findScenario } from '#lib/server/ai/conversation.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
  const scenario = await findScenario(params.id);
  if (!scenario) throw error(404, 'No such scenario');
  // A conversation left open is picked up where it was.
  const [open] = locals.user
    ? await getDb()
        .select({ id: conversationSessions.id, transcript: conversationSessions.transcript })
        .from(conversationSessions)
        .where(
          and(
            eq(conversationSessions.userId, locals.user.id),
            eq(conversationSessions.scenarioId, scenario.id),
            isNull(conversationSessions.finishedAt)
          )
        )
        .orderBy(desc(conversationSessions.startedAt))
        .limit(1)
    : [];
  const { contentHash, ...shown } = scenario;
  return { scenario: shown, open: open ?? null, aiAvailable: await conversationAvailable() };
};
