import type { PageServerLoad } from './$types';
import { listExams } from '$lib/server/exams';

export const load: PageServerLoad = async () => ({ exams: await listExams() });
