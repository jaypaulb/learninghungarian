import type { TodayCardSource } from '..';
import { lessonTitles } from '$lib/server/i18n';
import { currentLesson } from '../current-lesson';

export default {
  area: 'learn',
  order: 10,
  async load(db, userId, t) {
    const lesson = await currentLesson(db, userId);
    return (
      lesson && {
        title: lesson.started ? t('Continue where you left off') : t('Kezdjük! (Let’s begin!)'),
        action: (await lessonTitles(t.lang))(lesson).title,
        href: `/learn/${lesson.id}?from=next`
      }
    );
  }
} satisfies TodayCardSource;
