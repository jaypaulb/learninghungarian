import type { TrackSlug } from './tracks';

// Apart from tracks.ts: the router asks this on every page, which must not load the tracks' texts for it.
const SLUGS: Record<TrackSlug, true> = { 'cultural-knowledge': true, citizenship: true };
export const isTrack = (slug: string): slug is TrackSlug => Object.hasOwn(SLUGS, slug);
