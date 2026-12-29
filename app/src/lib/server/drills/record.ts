import { eq, inArray } from 'drizzle-orm';
import type { AnswerClass } from '#lib/engine/validate.ts';
import { getDb } from '#lib/server/db/index.ts';
import { drills, srsItems } from '#lib/server/db/schema.ts';
import { addToDay } from '#lib/server/habit/activity.ts';
import { logEvent, type EventOptions } from '#lib/server/progress/attempt-log.ts';
import { reviewItems } from '#lib/server/progress/record-attempt.ts';
import { updateSkills } from '#lib/server/progress/skills.ts';
import { answeredType } from './items';

/**
 * Record one drill answer: the event, the score of the drill's skill, and a review of its `srs`
 * cards. An event that is already stored changes nothing. Returns false if no drill has this ref.
 * `endsRound`: the browser's word that this was a round's last question, which completes the round.
 */
export async function recordDrillAnswer(
  userId: string,
  ref: string,
  result: AnswerClass,
  { selfGraded: _, endsRound, ...event }: EventOptions & { endsRound?: boolean } = {}
): Promise<boolean> {
  const type = await answeredType(ref);
  if (!type) return false;
  const drillId = ref.split(':')[1];
  await getDb().transaction(async (tx) => {
    const [drill] = await tx.select().from(drills).where(eq(drills.id, drillId));
    const stored = await logEvent(tx, userId, { ...event, source: 'drill', ref, result });
    if (!stored) return;
    if (endsRound) await addToDay(tx, userId, stored.occurredAt, { drills: 1 });
    await updateSkills(tx, userId, [drill.skill], result, stored.occurredAt);
    const cards = await tx.select({ srsItemId: srsItems.id, payload: srsItems.payload }).from(srsItems).where(inArray(srsItems.id, drill.srs));
    // `reading` is the skill that every lesson's cards have, so this is the same card as the lesson's.
    await reviewItems(tx, userId, cards, 'reading', type, result, stored);
  });
  return true;
}
