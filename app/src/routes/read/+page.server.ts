import type { PageServerLoad } from './$types';
import { matches, readFilters, startHere } from '#lib/read/library.ts';
import { pasteAvailable } from '#lib/server/read/paste.ts';
import { verifiedOwners } from '#lib/server/reviews/status.ts';
import { knownShares, listStories } from '#lib/server/stories/stories.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
  const userId = locals.user?.id ?? null;
  const [all, shares, verified] = await Promise.all([
    listStories(userId),
    userId ? knownShares(userId) : new Map<string, number>(),
    verifiedOwners('story')
  ]);
  const filters = readFilters(url.searchParams);
  const card = ({ id, title, titleEn, level, series, status, minutes, progress }: (typeof all)[number]) => ({
    id,
    title,
    titleEn,
    level,
    series,
    status: verified.has(id) && status !== 'draft' ? ('native_verified' as const) : status,
    minutes,
    state: userId ? (progress ?? ('new' as const)) : null,
    known: shares.get(id) ?? null
  });
  const next = startHere(all);
  return {
    stories: all.filter((s) => matches(s, filters)).map(card),
    next: next && card(next),
    filters,
    paste: await pasteAvailable(),
    levels: [...new Set(all.map((s) => s.level))],
    series: [...new Set(all.map((s) => s.series))],
    // For search engines: never a draft.
    listed: all.filter((s) => s.status !== 'draft').map(({ id, title, titleEn, level }) => ({ id, title, titleEn, level }))
  };
};
