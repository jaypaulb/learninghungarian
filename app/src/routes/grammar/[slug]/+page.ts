import type { PageLoad } from './$types';
import { loadSayIt } from '#lib/drills/say-it.ts';

export const load: PageLoad = async ({ data }) => ({ ...data, SayIt: await loadSayIt(data.items) });
