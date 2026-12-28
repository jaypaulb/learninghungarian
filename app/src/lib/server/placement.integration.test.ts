import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb } from '$lib/server/db';
import { exerciseProgress, lessonProgress, users } from '$lib/server/db/schema';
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
  });
});
