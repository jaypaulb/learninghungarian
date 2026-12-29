import { json } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import { lessons, stories } from '#lib/server/db/schema.ts';
import { live } from '#lib/server/stories/stories.ts';
import type { RequestHandler } from './$types';

/** The content version of every page that can be saved, for `refreshPages`. The same for everyone. */
export const GET: RequestHandler = async () => {
  const [learn, read] = await Promise.all([
    getDb().select({ id: lessons.id, version: lessons.contentVersion }).from(lessons),
    getDb().select({ id: stories.id, version: stories.contentVersion }).from(stories).where(live)
  ]);
  return json(Object.fromEntries([...learn.map((l) => [`/learn/${l.id}`, l.version]), ...read.map((s) => [`/read/${s.id}`, s.version])]));
};
