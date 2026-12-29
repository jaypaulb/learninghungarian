import type { LayoutServerLoad } from './$types';
import { dictionaryLoaded } from '#lib/server/dict/loaded.ts';
import { placementServed } from '#lib/server/placement.ts';
import { canReview } from '#lib/server/reviews/access.ts';
import { languageChoice, messages } from '#lib/server/i18n.ts';
import { pronunciationOn } from '#lib/server/pron/client.ts';
import { recordingNotice } from '#lib/server/speech/stt.ts';

export const load: LayoutServerLoad = async ({ locals }) => ({
  user: locals.user ? { id: locals.user.id, email: locals.user.email, reviewer: canReview(locals.user) } : null,
  accountMarker: locals.accountMarker, // see AccountCheck.svelte
  recordingNotice: recordingNotice(),
  languages: languageChoice,
  // Only to someone who chose another language: English readers download nothing of it.
  // shortcut: all of the interface goes with every full page load; split it by page if it grows past some 30 kB compressed.
  ...(locals.lang !== 'en' && { lang: locals.lang, messages: await messages(locals.lang) }),
  ...(pronunciationOn() && { pronunciation: true }), // hints on single sounds (services/pron)
  placement: placementServed, // whether pages may link to the placement test
  dictionary: await dictionaryLoaded() // whether Hungarian words can be tapped (HuText.svelte)
});
