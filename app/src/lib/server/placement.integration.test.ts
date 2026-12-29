import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb } from '#lib/server/db/index.ts';
import { exerciseProgress, lessonProgress, users } from '#lib/server/db/schema.ts';
import { getPlacement, getTicks, savePlacement, setTick } from './placement';

const RUN = Boolean(process.env.DATABASE_URL);
const email = `placement-${Date.now()}@example.com`;

describe.runIf(RUN)('placement and can-do storage', () => {
  afterAll(async () => {
    await getDb().delete(users).where(eq(users.email, email));
  });

  it('stores the result and completes no lesson', async () => {
    const [{ id }] = await getDb().insert(users).values({ email }).returning({ id: users.id });
    expect(await getPlacement(id)).toBeNull();
    await savePlacement(id, 'B1');
    expect((await getPlacement(id))?.level).toBe('B1');
    expect(await getDb().select().from(lessonProgress).where(eq(lessonProgress.userId, id))).toEqual([]);
    expect(await getDb().select().from(exerciseProgress).where(eq(exerciseProgress.userId, id))).toEqual([]);

    await setTick(id, 'a1-greet', true);
    await setTick(id, 'a2-order', true);
    await setTick(id, 'a1-greet', false);
    expect(await getTicks(id)).toEqual(['a2-order']);
    expect((await getPlacement(id))?.level).toBe('B1'); // the other setting is left alone

    await Promise.all(['a1-numbers', 'a1-family', 'b1-job', 'b2-long'].map((tick) => setTick(id, tick, true)));
    await setTick(id, 'b2-long', true); // ticking twice keeps one
    expect((await getTicks(id)).sort()).toEqual(['a1-family', 'a1-numbers', 'a2-order', 'b1-job', 'b2-long']);
  });
});
