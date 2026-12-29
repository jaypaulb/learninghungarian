import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { recordingSize } from '#lib/server/recording-size.ts';
import { isVerified } from '#lib/server/reviews/status.ts';
import { storyEnding } from '#lib/server/stories/ending.ts';
import { getStory, learnerWords, storyProgress } from '#lib/server/stories/stories.ts';

export const load: PageServerLoad = async ({ params, locals }) => {
  const story = await getStory(params.storyId);
  if (!story) error(404, 'Story not found');
  const user = locals.user?.id;
  const [words, progress, ending, bytes, verified] = await Promise.all([
    user ? learnerWords(user, story.id, story.sentences.flatMap((s) => s.tokens)) : {},
    user ? storyProgress(user, story.id) : null,
    storyEnding(story.id, user),
    recordingSize([story.sentences, story.sentences.map((s) => s.image && `/img/${s.image.file}`)]),
    isVerified('story', story.id)
  ]);
  // A draft keeps its label, which also keeps it out of search engines.
  const status = verified && story.status !== 'draft' ? ('native_verified' as const) : story.status;
  return { story: { ...story, status }, words, progress, ending, offline: { version: story.contentVersion, bytes } };
};
