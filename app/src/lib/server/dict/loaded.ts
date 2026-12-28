import { sql } from 'drizzle-orm';
import { liveEntries } from './live';

let loaded = false;

/**
 * Whether there is a dictionary to look words up in. Without one, pages show plain text: every tap
 * would answer "unknown word". A yes is remembered; a no is asked again, so an import needs no restart.
 */
export async function dictionaryLoaded(): Promise<boolean> {
  try {
    loaded ||= (await liveEntries(sql`true`).limit(1)).length > 0;
  } catch (err) {
    // Tapping is an extra: it must not take the pages down.
    console.error('dictionary check failed:', err instanceof Error ? err.message : err);
  }
  return loaded;
}
