import type { PageServerLoad } from './$types';
import { listDrills, suggestedDrills } from '#lib/server/drills/hub.ts';

export const load: PageServerLoad = async ({ locals }) => {
  const userId = locals.user?.id ?? null;
  const drills = await listDrills(userId);
  return {
    suggested: userId ? await suggestedDrills(userId) : [],
    levels: [...new Set(drills.map((d) => d.level))].map((level) => ({ level, drills: drills.filter((d) => d.level === level) }))
  };
};
