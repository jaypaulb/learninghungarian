import { error, json } from '@sveltejs/kit';
import { inArray } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { lessons } from '#lib/server/db/schema.ts';
import { isLang, titlesOf } from '#lib/server/i18n.ts';

/** `?lang=de&lesson=<id>&lesson=<id>`: the lessons' titles in that language, by id, null for one that is not translated. For a Today session begun in another language. */
export const GET: RequestHandler = async ({ locals, url, setHeaders }) => {
  if (!locals.user) error(401, 'Not signed in');
  const lang = url.searchParams.get('lang');
  const ids = url.searchParams.getAll('lesson');
  if (!isLang(lang) || !ids.length || ids.length > 10 || ids.some((id) => id.length > 200 || id.includes('\0'))) error(400, 'expected lang and up to 10 of lesson');
  const rows = await getDb().select({ id: lessons.id, title: lessons.title }).from(lessons).where(inArray(lessons.id, ids));
  setHeaders({ 'cache-control': 'private, no-store' });
  return json(Object.fromEntries(await Promise.all(rows.map(async (l) => [l.id, (await titlesOf(l, lang))[lang]]))));
};
