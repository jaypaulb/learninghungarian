import { dueToday } from '#lib/server/progress/review-cap.ts';
import type { TodayCardSource } from '..';

export default {
  area: 'review',
  order: 20,
  async load(_db, userId, t) {
    const { due, today, waiting } = await dueToday(userId);
    if (due === 0) return null;
    const title = !waiting
      ? due === 1
        ? t('1 word due for review')
        : t('{n} words due for review', { n: due })
      : today
        ? t('{n} today, {waiting} more waiting', { n: today, waiting })
        : t('Today’s reviews are done, {n} more waiting', { n: waiting });
    return { title, action: today ? t('Review now') : t('Open review'), href: '/review' };
  }
} satisfies TodayCardSource;
