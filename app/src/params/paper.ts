import { isTrack } from '$lib/exams/is-track';

/** A mock paper: any name under /exams that is not a track's. */
export const match = (slug: string) => !isTrack(slug);
