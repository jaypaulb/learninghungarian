import type { PageServerLoad } from './$types';
import { listStories } from '$lib/server/stories/stories';

export const load: PageServerLoad = async () => ({ stories: await listStories() });
