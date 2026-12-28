import type { PageServerLoad } from './$types';
import { listTopics } from '$lib/server/grammar/topics';

export const load: PageServerLoad = async () => ({ topics: await listTopics() });
