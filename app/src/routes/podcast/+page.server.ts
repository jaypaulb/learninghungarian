import { isSwitchedOff } from '#lib/features.ts';
import { episodes, feedPath, levels, rights } from '#lib/server/podcast.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
  const items = await episodes();
  return {
    rights,
    read: !isSwitchedOff('/read'),
    feeds: ['', ...levels(items)].map((level) => ({
      label: level || 'All levels', female: feedPath('f', level), male: feedPath('m', level)
    }))
  };
};
