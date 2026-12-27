// Answers given without an account, kept in this browser until the learner creates one or signs in.
// The About page says what is stored here: change it together with this file.
import type { AnswerClass } from '$lib/engine/validate';
import type { SelfGrade } from '$lib/engine/scheduler';

export const GUEST_KEY = 'lh.guest.v1';
export const GUEST_CAP = 2000;

export type GuestEvent = { exerciseId: string; result: AnswerClass; eventId: string; occurredAt: string; selfGraded?: SelfGrade };

// Storage can be blocked or full, and its content can be anything: never let that break a lesson.
export function guestEvents(): GuestEvent[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(GUEST_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    // One bad entry would make the server refuse every other one with it.
    return stored.filter(
      (e) =>
        typeof e?.exerciseId === 'string' &&
        ['correct', 'accent', 'wrong'].includes(e.result) &&
        typeof e.eventId === 'string' &&
        typeof e.occurredAt === 'string' &&
        [undefined, 'hard', 'easy'].includes(e.selfGraded)
    );
  } catch {
    return [];
  }
}

function save(events: GuestEvent[]) {
  try {
    if (events.length) localStorage.setItem(GUEST_KEY, JSON.stringify(events.slice(-GUEST_CAP)));
    else localStorage.removeItem(GUEST_KEY);
  } catch {
    // the answer is not kept
  }
}

export function addGuestEvent({ exerciseId, result, eventId, occurredAt, selfGraded }: GuestEvent) {
  save([...guestEvents(), { exerciseId, result, eventId, occurredAt, selfGraded }]);
}

/** Removes only these, so that an answer another tab added in the meantime stays. */
export function removeGuestEvents(sent: GuestEvent[]) {
  const ids = new Set(sent.map((e) => e.eventId));
  save(guestEvents().filter((e) => !ids.has(e.eventId)));
}

export const clearGuest = () => save([]);
