import type { PageServerLoad } from './$types';
import { listeningStory } from '#lib/server/stories/listening.ts';

export const load: PageServerLoad = async ({ params }) => ({ story: await listeningStory(params.storyId) });
