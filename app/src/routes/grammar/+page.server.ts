import type { PageServerLoad } from './$types';
import { listTopics } from '#lib/server/grammar/topics.ts';

export const load: PageServerLoad = async () => ({ topics: await listTopics() });
