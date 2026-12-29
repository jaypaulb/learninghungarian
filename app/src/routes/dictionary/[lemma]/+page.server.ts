import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { wordSections } from '#lib/server/dict/page.ts';
import { wordStates } from '#lib/server/words/state.ts';

export const load: PageServerLoad = async ({ params, locals }) => {
  const sections = await wordSections(params.lemma);
  if (!sections.length) error(404, 'Word not found');
  return { sections, learner: locals.user ? await wordStates(locals.user.id, sections.map((s) => s.id)) : null };
};
