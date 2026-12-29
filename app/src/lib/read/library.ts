// The library page at /read: what its address may ask for, and which story to offer next.
import type { StorySeries } from '#lib/engine/story.ts';

/** The series' names on the page, in the order they are shown within a level. */
export const SERIES: Record<StorySeries, string> = {
  bedtime: 'Bedtime',
  budapest: 'Budapest',
  'real-life': 'Real life',
  hungary: 'Hungary',
  classics: 'Classics',
  single: 'Single stories'
};
const SERIES_ORDER = Object.keys(SERIES);
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
/** The lengths offered, in minutes. */
export const LENGTHS = [3, 5, 10];
const MAX_MINUTES = 120;
/** Below this share of known words a story is called a stretch. */
export const STRETCH_BELOW = 60;

type Shelved = { id: string; level: string; series: StorySeries; position: number; minutes: number };

/** By level, then series, then place in the series. */
export const inOrder = <T extends Shelved>(stories: T[]): T[] =>
  [...stories].sort(
    (a, b) =>
      LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) ||
      SERIES_ORDER.indexOf(a.series) - SERIES_ORDER.indexOf(b.series) ||
      a.position - b.position ||
      (a.id < b.id ? -1 : 1)
  );

export type Filters = { level: string | null; series: StorySeries | null; max: number | null };

/** What the address asks for. Anything it cannot mean is ignored. */
export function readFilters(params: URLSearchParams): Filters {
  const level = params.get('level');
  const series = params.get('series');
  const max = params.get('max');
  const minutes = max && /^\d{1,3}$/.test(max) ? Number(max) : 0;
  return {
    level: level && LEVELS.includes(level) ? level : null,
    series: series && Object.hasOwn(SERIES, series) ? (series as StorySeries) : null,
    max: minutes >= 1 && minutes <= MAX_MINUTES ? minutes : null
  };
}

export const matches = (story: Shelved, { level, series, max }: Filters) =>
  (!level || story.level === level) && (!series || story.series === series) && (!max || story.minutes <= max);

/** The library's address with these filters. */
export function address({ level, series, max }: Filters): string {
  const query = new URLSearchParams();
  if (level) query.set('level', level);
  if (series) query.set('series', series);
  if (max) query.set('max', String(max));
  return query.size ? `/read?${query}` : '/read';
}

/**
 * The story to read next, of stories `inOrder`. With none finished, the first. Otherwise the next
 * unfinished one of the series of the story finished last, going back to its start if only earlier
 * ones are left, and then the first unfinished one anywhere. Null when all are finished.
 */
export function startHere<T extends Shelved & { finishedAt: Date | null }>(stories: T[]): T | null {
  const unread = stories.filter((s) => !s.finishedAt);
  const [last] = stories.filter((s) => s.finishedAt).sort((a, b) => b.finishedAt!.getTime() - a.finishedAt!.getTime());
  // "single" is no series: its stories have nothing to do with each other.
  const rest = last && last.series !== 'single' ? unread.filter((s) => s.series === last.series).sort((a, b) => a.position - b.position) : [];
  return rest.find((s) => s.position > last.position) ?? rest[0] ?? unread[0] ?? null;
}
