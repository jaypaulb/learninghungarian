import { LEECH_LAPSES, ratingFor, schedule, type CardState, type SelfGrade } from '#lib/engine/scheduler.ts';
import type { AnswerClass } from '#lib/engine/validate.ts';
import type { Waiting } from '#lib/offline/db.ts';

export function gradeOffline(state: CardState, answer: AnswerClass, selfGraded: SelfGrade | undefined, at: Date) {
  const next = schedule(state, ratingFor(answer, selfGraded), at);
  return { ...next, setAside: answer === 'wrong' && next.card.lapses >= LEECH_LAPSES };
}

type Card = { srsItemId: string; skill: string; modality: string; direction: string; state?: CardState };

/** A saved batch starts at the last download. Pending answers are its only local changes. */
export function dueOffline<T extends Card>(cards: T[], events: Waiting[], now: Date, remaining = Infinity): T[] {
  const aside = new Set<string>();
  const pending = events.filter((e) => e.url === '/api/review')
    .sort((a, b) => String(a.body.occurredAt).localeCompare(String(b.body.occurredAt)) || a.eventId.localeCompare(b.eventId));
  const due = cards.flatMap((card) => {
    let state = card.state;
    if (!state) return [card];
    let dueAt = now;
    for (const { body } of pending) {
      if (body.srsItemId !== card.srsItemId || body.skill !== card.skill ||
          body.modality !== card.modality || body.direction !== card.direction) continue;
      const at = new Date(Math.min(now.getTime(), Date.parse(body.occurredAt as string)));
      const next = gradeOffline(state, body.result as AnswerClass, body.selfGraded as SelfGrade, at);
      state = next.card;
      dueAt = next.dueAt;
      if (next.setAside) aside.add(card.srsItemId);
    }
    return dueAt <= now ? [{ ...card, state }] : [];
  });
  const midnight = new Date(now).setUTCHours(0, 0, 0, 0);
  const done = pending.filter((e) => e.at >= midnight).length;
  return due.filter((card) => !aside.has(card.srsItemId)).slice(0, Math.max(0, remaining - done));
}
