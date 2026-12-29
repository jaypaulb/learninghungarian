import { env } from '$env/dynamic/public';

// The queue loads before SvelteKit sets the public environment. Read it only when asked.
export const hasOffline = (features = '') => features.split(',').some((s) => s.trim().toLowerCase() === 'offline');
export const offlineReviews = () => hasOffline(env.PUBLIC_FEATURES) &&
  !!env.PUBLIC_FEATURES?.split(',').some((s) => s.trim().toLowerCase() === 'offline-reviews');
