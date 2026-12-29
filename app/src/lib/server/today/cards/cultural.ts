import { today } from '$lib/exams/plan';
import { TRACKS, trackOf } from '$lib/exams/tracks';
import { topicReaders, topicsOf } from '$lib/server/exams/cultural';
import { getPlan } from '$lib/server/exams/plan';
import type { TodayCardSource } from '..';

/** For a learner whose study plan is for an exam with a study track: the first topic with a reader left to read, then the mocks. */
export default {
  area: 'exams',
  order: 25,
  async load(_db, userId) {
    const plan = await getPlan(userId);
    const track = plan && trackOf(plan.exam);
    if (!track || !topicsOf(track).length || plan.date < today()) return null;
    const readers = await topicReaders(userId);
    const next = topicsOf(track).find((t) => readers.get(t.id)?.some((r) => !r.read));
    return {
      title: `Your ${TRACKS[track].name}`,
      action: next ? `Topic: ${next.title.en}` : 'Sit a mock exam',
      href: `/exams/${track}${next ? `/${next.id}` : '#mocks'}`
    };
  }
} satisfies TodayCardSource;
