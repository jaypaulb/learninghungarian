import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { getDb } from '#lib/server/db/index.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { contentReviews, drillFrames, drills, reviewQueueItems, srsItems, userSrsState } from '#lib/server/db/schema.ts';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { audioId, PAIR_VOICES } from '../../../../scripts/audio-lib.mjs';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import { syncReviewItems } from '../../../../scripts/review-items.mjs';
import { drillItems } from './items';
import { recordDrillAnswer } from './record';
import type { DrillFrame } from './items';

const id = `sounds-${randomUUID()}`;
const frame: DrillFrame = { id: 'which', ask: 'hear', pairs: [[{ hu: 'kor', en: 'age' }, { hu: 'kór', en: 'disease' }]] };
const type = contentTypes.find((t) => t.name === 'drills')!;

/** What the content import does with the clips of one drill, when its words are spoken by `voices`. */
async function importClips(voices: string[]) {
  const manifest = Object.fromEntries(
    ['kor', 'kór'].map((text) => [audioId(text), { text, chars: 3, bundle: 'b', files: voices.map((voice) => ({ voice, sha256: `${voice}-${text}` })) }])
  );
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const docs = [{ id, file: 'content/drills/d.yaml', level: 'A1', title: 'D', frames: [frame] }];
    await syncReviewItems(client as never, [{ type, docs }], { contentDir: 'content', manifest });
  } finally {
    await client.end();
  }
}
const clips = () => getDb().select().from(reviewQueueItems).where(and(eq(reviewQueueItems.kind, 'audio'), eq(reviewQueueItems.ownerId, id)));
const confirm = async (voice: string) => {
  for (const c of (await clips()).filter((c) => c.ref.startsWith(`${voice}/`)))
    await getDb().insert(contentReviews).values({ itemId: c.id, contentHash: c.contentHash, hu: c.hu, verdict: 'ok' });
};

describe.skipIf(!process.env.DATABASE_URL)('a voice of the sound pairs that is replaced', () => {
  // The import retires every clip it does not hold.
  useOwnDatabase('replaced_voice');

  it('leaves the queue and is never played again, and a learner keeps their answers', async () => {
    const card = `grammar:${id}`;
    await getDb().insert(srsItems).values({ id: card, kind: 'grammar', payload: {} });
    await getDb().insert(drills).values({ id, title: 'T', skill: 'vowel-length', level: 'A1', status: 'reviewed', srs: [card], contentVersion: 1, contentHash: 'x' });
    await getDb().insert(drillFrames).values({ drillId: id, id: frame.id, position: 0, frame });
    // `commons` stands for the old voice: any key the manifest still knows will do.
    await importClips(['f', 'm', 'commons']);
    for (const voice of ['f', 'm', 'commons']) await confirm(voice);
    const { id: userId } = await getOrCreateUserByEmail(`replaced-${randomUUID()}@example.com`);
    const ref = `drill:${id}:which:kor-kór-kór`;
    expect(await recordDrillAnswer(userId, ref, 'wrong')).toBe(true);
    const cards = () => getDb().select().from(userSrsState).where(eq(userSrsState.userId, userId));
    const before = await cards();
    expect(before).toMatchObject([{ srsItemId: card, reps: 0 }]);

    await importClips(PAIR_VOICES);
    const voices = async (current: boolean) => [...new Set((await clips()).filter((c) => c.current === current).map((c) => c.ref.split('/')[0]))].sort();
    expect(await voices(true)).toEqual([...PAIR_VOICES].sort());
    expect(await voices(false)).toEqual(['commons']);
    // Two confirmed voices are left: closed until a new one is confirmed, and nothing of the learner's is lost.
    expect(await drillItems(id)).toEqual([]);
    expect(await cards()).toEqual(before);
    // The answer to a question of a round built before the import still counts.
    expect(await recordDrillAnswer(userId, ref, 'correct')).toBe(true);
    expect(await cards()).toMatchObject([{ srsItemId: card, reps: 1 }]);

    await confirm('f3');
    for (let n = 0; n < 20; n++)
      for (const item of await drillItems(id)) expect((item.exercise.payload as { audioUrl: string }).audioUrl).toMatch(/^\/audio\/(f|m|f3)\//);
    expect((await drillItems(id)).map((i) => i.ref)).toContain(ref);
  });
});
