import type { PageServerLoad } from './$types';
import { pasteAvailable } from '$lib/server/read/paste';

export const load: PageServerLoad = async () => ({ available: await pasteAvailable() });
