import type { LayoutServerLoad } from './$types';
import { dictionaryLoaded } from '$lib/server/dict/loaded';
import { placementServed } from '$lib/server/placement';

export const load: LayoutServerLoad = async ({ locals }) => ({
  user: locals.user ? { id: locals.user.id, email: locals.user.email } : null,
  accountMarker: locals.accountMarker, // see AccountCheck.svelte
  placement: placementServed, // whether pages may link to the placement test
  dictionary: await dictionaryLoaded() // whether Hungarian words can be tapped (HuText.svelte)
});
