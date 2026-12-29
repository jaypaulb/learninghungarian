import type { LayoutServerLoad } from './$types';
import { dictionaryLoaded } from '$lib/server/dict/loaded';
import { placementServed } from '$lib/server/placement';
import { canReview } from '$lib/server/reviews/access';
import { pronunciationOn } from '$lib/server/pron/client';
import { recordingNotice } from '$lib/server/speech/stt';

export const load: LayoutServerLoad = async ({ locals }) => ({
  user: locals.user ? { id: locals.user.id, email: locals.user.email, reviewer: canReview(locals.user) } : null,
  accountMarker: locals.accountMarker, // see AccountCheck.svelte
  recordingNotice: recordingNotice(),
  ...(pronunciationOn() && { pronunciation: true }), // hints on single sounds (services/pron)
  placement: placementServed, // whether pages may link to the placement test
  dictionary: await dictionaryLoaded() // whether Hungarian words can be tapped (HuText.svelte)
});
