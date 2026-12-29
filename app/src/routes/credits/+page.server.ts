import type { PageServerLoad } from './$types';
import { recordingCredits } from '#lib/server/drills/credits.ts';

export const load: PageServerLoad = async () => ({ recordings: await recordingCredits() });
