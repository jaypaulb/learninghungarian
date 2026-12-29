import type { TodayCardSource } from '..';
import { lessonTitles } from '#lib/server/i18n.ts';
import { currentLesson } from '../current-lesson';

export default {
  area: 'learn',
  order: 10,
  async load(db, userId, t) {
    const lesson = await currentLesson(db, userId);
    if (!lesson) return null;
    const { title, titleLang } = (await lessonTitles(t.lang))(lesson);
    return {
      title: lesson.started ? t('Continue where you left off') : t('Kezdjük! (Let’s begin!)'),
      action: title,
      course: { text: title, lang: titleLang },
      href: `/learn/${lesson.id}?from=next`
    };
  }
} satisfies TodayCardSource;
