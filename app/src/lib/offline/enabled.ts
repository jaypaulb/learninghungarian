import { env } from '$env/dynamic/public';

export const named = (features = '', name: string) => features.split(',').some((s) => s.trim().toLowerCase() === name);
// The queue loads before SvelteKit sets the public environment. Read it only when asked.
export const hasOffline = (features = '') => named(features, 'offline');
export const offlineReviews = () => hasOffline(env.PUBLIC_FEATURES) && named(env.PUBLIC_FEATURES, 'offline-reviews');
