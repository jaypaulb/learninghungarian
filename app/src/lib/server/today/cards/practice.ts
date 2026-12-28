import { suggestedDrills } from '$lib/server/drills/hub';
import type { TodayCardSource } from '..';

export default {
  area: 'practice',
  order: 30,
  async load(_db, userId) {
    const [drill] = await suggestedDrills(userId);
    return drill ? { title: 'Work on a weak point', action: `Practise: ${drill.title}`, href: `/practice/${drill.id}` } : null;
  }
} satisfies TodayCardSource;
