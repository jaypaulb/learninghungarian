import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { recordingSize } from '$lib/server/recording-size';
import { storyEnding } from '$lib/server/stories/ending';
import { getStory, learnerWords, storyProgress } from '$lib/server/stories/stories';

export const load: PageServerLoad = async ({ params, locals }) => {
  const story = await getStory(params.storyId);
  if (!story) error(404, 'Story not found');
  const user = locals.user?.id;
  const [words, progress, ending, bytes] = await Promise.all([
    user ? learnerWords(user, story.id, story.sentences.flatMap((s) => s.tokens)) : {},
    user ? storyProgress(user, story.id) : null,
    storyEnding(story.id, user),
    recordingSize([story.sentences, story.sentences.map((s) => s.image && `/img/${s.image.file}`)])
  ]);
  return { story, words, progress, ending, offline: { version: story.contentVersion, bytes } };
};
