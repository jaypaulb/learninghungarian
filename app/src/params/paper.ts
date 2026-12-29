import { isTrack } from '$lib/exams/tracks';

/** A mock paper: any name under /exams that is not a track's. */
export const match = (slug: string) => !isTrack(slug);
