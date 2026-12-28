import { eq, inArray } from 'drizzle-orm';
import type { AnswerClass } from '$lib/engine/validate';
import { getDb } from '$lib/server/db';
import { drills, srsItems } from '$lib/server/db/schema';
import { logEvent, type EventOptions } from '$lib/server/progress/attempt-log';
import { reviewItems } from '$lib/server/progress/record-attempt';
import { updateSkills } from '$lib/server/progress/skills';
import { drillItems } from './items';

/**
 * Record one drill answer: the event, the score of the drill's skill, and a review of its `srs`
 * cards. An event that is already stored changes nothing. Returns false if no drill has this ref.
 */
export async function recordDrillAnswer(
  userId: string,
  ref: string,
  result: AnswerClass,
  { selfGraded: _, ...event }: EventOptions = {}
): Promise<boolean> {
  const [kind, drillId, frameId] = ref.split(':');
  if (kind !== 'drill' || !frameId) return false;
  const item = (await drillItems(drillId, frameId)).find((i) => i.ref === ref);
  if (!item) return false;
  await getDb().transaction(async (tx) => {
    const [drill] = await tx.select().from(drills).where(eq(drills.id, drillId));
    const stored = await logEvent(tx, userId, { ...event, source: 'drill', ref, result });
    if (!stored) return;
    await updateSkills(tx, userId, [drill.skill], result, stored.occurredAt);
    const cards = await tx.select({ srsItemId: srsItems.id, payload: srsItems.payload }).from(srsItems).where(inArray(srsItems.id, drill.srs));
    // `reading` is the skill that every lesson's cards have, so this is the same card as the lesson's.
    await reviewItems(tx, userId, cards, 'reading', item.exercise.type, result, stored);
  });
  return true;
}
