import { dueToday } from '$lib/server/progress/review-cap';
import type { TodayCardSource } from '..';

export default {
  area: 'review',
  order: 20,
  async load(_db, userId) {
    const { due, today, waiting } = await dueToday(userId);
    if (due === 0) return null;
    const title = !waiting
      ? `${due} word${due === 1 ? '' : 's'} due for review`
      : today
        ? `${today} today, ${waiting} more waiting`
        : `Today’s reviews are done, ${waiting} more waiting`;
    return { title, action: today ? 'Review now' : 'Open review', href: '/review' };
  }
} satisfies TodayCardSource;
