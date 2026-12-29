import type { PageServerLoad } from './$types';
import { CAN_DO, getTicks, publishedLessons } from '#lib/server/placement.ts';

export const load: PageServerLoad = async ({ locals }) => {
  const titles = new Map((await publishedLessons()).map((l) => [l.id, l.title]));
  return {
    levels: CAN_DO.map(({ level, statements }) => ({
      level,
      statements: statements.map((s) => ({
        id: s.id,
        text: s.text,
        lessons: s.lessons.flatMap((id) => (titles.has(id) ? [{ id, title: titles.get(id)! }] : []))
      }))
    })),
    ticks: locals.user ? await getTicks(locals.user.id) : []
  };
};
