import { startHere } from '$lib/read/library';
import { listStories } from '$lib/server/stories/stories';
import type { TodayCardSource } from '..';

export default {
  area: 'read',
  order: 40,
  async load(_db, userId, t) {
    const story = startHere(await listStories(userId));
    return story && { title: t('A story for you'), action: t('Read: {story}', { story: story.title }), course: { text: story.title, lang: 'hu' }, href: `/read/${story.id}` };
  }
} satisfies TodayCardSource;
