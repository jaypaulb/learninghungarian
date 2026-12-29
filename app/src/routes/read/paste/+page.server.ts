import type { PageServerLoad } from './$types';
import { pasteAvailable } from '#lib/server/read/paste.ts';

export const load: PageServerLoad = async () => ({ available: await pasteAvailable() });
