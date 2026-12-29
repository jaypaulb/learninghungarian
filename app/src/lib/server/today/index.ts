import type { Translate } from '#lib/i18n.ts';
import { getDb } from '#lib/server/db/index.ts';
import { DESTINATIONS, type AreaId, type Destination } from '#lib/features.ts';

export type TodayCard = {
  title: string;
  /** The link's text: what the learner opens. */
  action: string;
  /** The title of something in the course that `action` has in it, and its language where that is not English. */
  course?: { text: string; lang?: string };
  href: string;
};

/** What each file in ./cards exports as its default. How to add one: docs/build-agent-handbook.md. */
export type TodayCardSource = {
  /** The area the card links to. While that is switched off, the card is not loaded or shown. */
  area: AreaId;
  /** Lowest first. The first card shown gets the large button. */
  order: number;
  /** Null when there is nothing for this learner to do. `t` puts the card's texts in the learner's language. */
  load: (db: ReturnType<typeof getDb>, userId: string, t: Translate) => Promise<TodayCard | null>;
};

/** Cards by id, which is the file's name. Equal orders are settled by id. */
export function pickSources(sources: Record<string, TodayCardSource>, destinations: Destination[] = DESTINATIONS) {
  return Object.entries(sources)
    .map(([id, source]) => ({ id, ...source }))
    .filter((s) => destinations.some((d) => d.id === s.area && d.enabled))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
}

const files = import.meta.glob<TodayCardSource>('./cards/*.ts', { eager: true, import: 'default' });
const SOURCES = Object.fromEntries(
  Object.entries(files).map(([path, source]) => [path.slice('./cards/'.length, -'.ts'.length), source])
);

export async function todayCards(userId: string, t: Translate) {
  const db = getDb();
  const cards = await Promise.all(
    pickSources(SOURCES).map(async ({ id, load }) => {
      const card = await load(db, userId, t);
      return card && { id, ...card };
    })
  );
  return cards.filter((card) => card !== null);
}
