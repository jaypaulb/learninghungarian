import { eq, sql } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { userSettings } from '#lib/server/db/schema.ts';

/** One preference of one learner, or `fallback` if it was never set. */
export async function getSetting<T>(userId: string, key: string, fallback: T): Promise<T> {
  const [row] = await getDb().select().from(userSettings).where(eq(userSettings.userId, userId));
  return row && Object.hasOwn(row.data, key) ? (row.data[key] as T) : fallback;
}

/** `value` must be JSON. The other keys are left alone, also when two are set at the same moment. */
export async function setSetting(userId: string, key: string, value: unknown): Promise<void> {
  await getDb()
    .insert(userSettings)
    .values({ userId, data: { [key]: value } })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { data: sql`${userSettings.data} || excluded.data` }
    });
}

/** Adds `item` to, or removes it from, a list setting. One statement, so that two saves at the same moment both count. */
export async function setListItem(userId: string, key: string, item: string, present: boolean): Promise<void> {
  const others = sql`coalesce(${userSettings.data} -> ${key}::text, '[]'::jsonb) - ${item}::text`;
  const list = present ? sql`(${others}) || to_jsonb(${item}::text)` : others;
  await getDb()
    .insert(userSettings)
    .values({ userId, data: { [key]: present ? [item] : [] } })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { data: sql`jsonb_set(${userSettings.data}, array[${key}::text], ${list})` }
    });
}
