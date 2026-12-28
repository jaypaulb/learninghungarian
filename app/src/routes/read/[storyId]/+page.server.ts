import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getStory, learnerWords, storyProgress } from '$lib/server/stories/stories';

export const load: PageServerLoad = async ({ params, locals }) => {
  const story = await getStory(params.storyId);
  if (!story) error(404, 'Story not found');
  const user = locals.user?.id;
  const [words, progress] = await Promise.all([
    user ? learnerWords(user, story.id, story.sentences.flatMap((s) => s.tokens)) : {},
    user ? storyProgress(user, story.id) : null
  ]);
  return { story, words, progress };
};
