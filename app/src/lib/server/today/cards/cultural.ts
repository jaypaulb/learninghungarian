import { today } from '$lib/exams/plan';
import { TOPICS, topicReaders } from '$lib/server/exams/cultural';
import { getPlan } from '$lib/server/exams/plan';
import type { TodayCardSource } from '..';

/** For a learner whose study plan is for the cultural knowledge exam: the first topic with a reader left to read, then the mocks. */
export default {
  area: 'exams',
  order: 25,
  async load(_db, userId) {
    const plan = await getPlan(userId);
    if (plan?.exam !== 'cultural' || plan.date < today()) return null;
    const readers = await topicReaders(userId);
    const next = TOPICS.find((t) => readers.get(t.id)?.some((r) => !r.read));
    return {
      title: 'Your cultural knowledge exam',
      action: next ? `Topic: ${next.title.en}` : 'Sit a mock exam',
      href: `/exams/cultural-knowledge${next ? `/${next.id}` : '#mocks'}`
    };
  }
} satisfies TodayCardSource;
