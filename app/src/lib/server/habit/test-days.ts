/** For tests: days of activity, in seconds, written straight to the learner's totals. */
import { getDb } from '#lib/server/db/index.ts';
import { addToDay } from './activity';

export const addDays = (userId: string, seconds: Record<string, number>, more: { stories?: number; lessons?: number; drills?: number } = {}) =>
  getDb().transaction(async (tx) => {
    for (const [day, s] of Object.entries(seconds)) await addToDay(tx, userId, new Date(`${day}T12:00:00Z`), { activeMs: s * 1000, ...more });
  });
