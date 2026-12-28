import { startHere } from '$lib/read/library';
import { listStories } from '$lib/server/stories/stories';
import type { TodayCardSource } from '..';

export default {
  area: 'read',
  order: 40,
  async load(_db, userId) {
    const story = startHere(await listStories(userId));
    return story && { title: 'A story for you', action: `Read: ${story.title}`, href: `/read/${story.id}` };
  }
} satisfies TodayCardSource;
