import { today } from '#lib/exams/plan.ts';
import { trackOf, type TrackSlug } from '#lib/exams/tracks.ts';
import { topicReaders, topicsOf } from '#lib/server/exams/cultural.ts';
import { getPlan } from '#lib/server/exams/plan.ts';
import type { TodayCardSource } from '..';

const TITLES: Record<TrackSlug, string> = {
  'cultural-knowledge': /* i18n */ 'Your cultural knowledge exam',
  citizenship: /* i18n */ 'Your citizenship exam'
};

/** For a learner whose study plan is for an exam with a study track: the first topic with a reader left to read, then the mocks. */
export default {
  area: 'exams',
  order: 25,
  async load(_db, userId, t) {
    const plan = await getPlan(userId);
    const track = plan && trackOf(plan.exam);
    if (!track || !topicsOf(track).length || plan.date < today()) return null;
    const readers = await topicReaders(userId);
    const next = topicsOf(track).find((t) => readers.get(t.id)?.some((r) => !r.read));
    return {
      title: t(TITLES[track]),
      action: next ? t('Topic: {topic}', { topic: next.title.en }) : t('Sit a mock exam'),
      course: next && { text: next.title.en },
      href: `/exams/${track}${next ? `/${next.id}` : '#mocks'}`
    };
  }
} satisfies TodayCardSource;
