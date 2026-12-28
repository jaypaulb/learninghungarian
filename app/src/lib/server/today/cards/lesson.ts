import type { TodayCardSource } from '..';
import { currentLesson } from '../current-lesson';

export default {
  area: 'learn',
  order: 10,
  async load(db, userId) {
    const lesson = await currentLesson(db, userId);
    return (
      lesson && {
        title: lesson.started ? 'Continue where you left off' : 'Kezdjük! (Let’s begin!)',
        action: lesson.title,
        href: `/learn/${lesson.id}?from=next`
      }
    );
  }
} satisfies TodayCardSource;
