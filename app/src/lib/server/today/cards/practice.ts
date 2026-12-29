import { suggestedDrills } from '#lib/server/drills/hub.ts';
import type { TodayCardSource } from '..';

export default {
  area: 'practice',
  order: 30,
  async load(_db, userId, t) {
    const [drill] = await suggestedDrills(userId);
    return drill ? { title: t('Work on a weak point'), action: t('Practise: {drill}', { drill: drill.title }), course: { text: drill.title }, href: `/practice/${drill.id}` } : null;
  }
} satisfies TodayCardSource;
