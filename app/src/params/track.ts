import { isTrack } from '$lib/exams/tracks';

/** An exam with a study track. Any other address under /exams is a mock paper's. */
export const match = isTrack;
