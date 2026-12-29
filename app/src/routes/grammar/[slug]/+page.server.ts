import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { isSwitchedOff } from '#lib/features.ts';
import { buildRound } from '#lib/server/drills/round.ts';
import { isVerified } from '#lib/server/reviews/status.ts';
import { getTopic, tableWords } from '#lib/server/grammar/topics.ts';

export const load: PageServerLoad = async ({ params, locals, depends }) => {
  depends('drill:round');
  const topic = await getTopic(params.slug);
  if (!topic) error(404, 'Grammar page not found');
  if (topic.retired) {
    if (topic.redirectTo) redirect(301, `/grammar/${topic.redirectTo}`);
    error(410, 'This grammar page has been taken down');
  }
  const { id, title, summary, level, status, blocks, sources, drillId, taughtIn, relatedTopics } = topic;
  return {
    topic: { id, title, summary, level, status, verified: await isVerified('grammar', id), blocks, sources, drillId: drillId!, taughtIn, relatedTopics },
    words: isSwitchedOff('/dictionary') ? [] : await tableWords(blocks),
    // With Practice switched off, /api/attempts refuses drill answers: no round then.
    items: isSwitchedOff('/practice') ? [] : await buildRound(drillId!, locals.user?.id ?? null, 5)
  };
};
