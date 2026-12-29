import type { PageServerLoad } from './$types';
import { topicsOf } from '$lib/server/exams/cultural';
import { pasteAvailable } from '$lib/server/read/paste';

export const load: PageServerLoad = async () => ({ paste: await pasteAvailable(), citizenship: topicsOf('citizenship').length > 0 });
