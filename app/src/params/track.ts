import { isTrack } from '$lib/exams/tracks';

/** An exam with a study track. Any other name under /exams is a mock paper's (paper.ts). */
export const match = isTrack;
