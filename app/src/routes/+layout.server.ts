import type { LayoutServerLoad } from './$types';
import { placementServed } from '$lib/server/placement';
import { canReview } from '$lib/server/reviews/access';

export const load: LayoutServerLoad = async ({ locals }) => ({
  user: locals.user ? { id: locals.user.id, email: locals.user.email, reviewer: canReview(locals.user) } : null,
  accountMarker: locals.accountMarker, // see AccountCheck.svelte
  placement: placementServed // whether pages may link to the placement test
});
