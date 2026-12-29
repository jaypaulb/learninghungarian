// Answers given without an account, kept in this browser until the learner creates one or signs in.
// The About page says what is stored here: change it together with this file.
import { readCookie } from '#lib/account-marker.ts';
import type { AnswerClass } from '#lib/engine/validate.ts';
import type { SelfGrade } from '#lib/engine/scheduler.ts';
import { guestFull } from '#lib/offline/status.ts';

export const GUEST_KEY = 'lh.guest.v1';
export const GUEST_CAP = 2000;
/** Answers per merge request: each request is one short transaction. */
export const GUEST_BATCH = 100;
export const EXERCISE_ID_MAX = 200;
export const SIGNED_OUT_COOKIE = 'lh_signed_out';
const OWNER_KEY = 'lh.guest.owner';
/** Set when a sign-out has been noticed, until `offline/db.ts` has removed the saved pages too, which takes longer. */
export const SWEEP_COOKIE = 'lh_sweep';

export type GuestEvent = { exerciseId: string; result: AnswerClass; eventId: string; occurredAt: string; selfGraded?: SelfGrade };

// Storage can be blocked or full, and its content can be anything: never let that break a lesson.
export function guestEvents(): GuestEvent[] {
  dropIfSignedOut();
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(GUEST_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    // One bad entry would make the server refuse every other one with it.
    return stored.filter(
      (e) =>
        typeof e?.exerciseId === 'string' &&
        e.exerciseId.length <= EXERCISE_ID_MAX &&
        !e.exerciseId.includes('\0') &&
        ['correct', 'accent', 'wrong'].includes(e.result) &&
        typeof e.eventId === 'string' &&
        typeof e.occurredAt === 'string' &&
        [undefined, 'hard', 'easy'].includes(e.selfGraded)
    );
  } catch {
    return [];
  }
}

/** False if this browser has no room, or allows no storage. */
function save(events: GuestEvent[]): boolean {
  try {
    if (events.length) localStorage.setItem(GUEST_KEY, JSON.stringify(events.slice(-GUEST_CAP)));
    else {
      localStorage.removeItem(GUEST_KEY);
      localStorage.removeItem(OWNER_KEY);
    }
    return true;
  } catch {
    return false;
  }
}

export function addGuestEvent({ exerciseId, result, eventId, occurredAt, selfGraded }: GuestEvent) {
  guestFull.set(!save([...guestEvents(), { exerciseId, result, eventId, occurredAt, selfGraded }]));
}

/** Removes only these, so that an answer another tab added in the meantime stays. */
export function removeGuestEvents(sent: GuestEvent[]) {
  const ids = new Set(sent.map((e) => e.eventId));
  save(guestEvents().filter((e) => !ids.has(e.eventId)));
}

export const clearGuest = () => void save([]);

// Every read goes through here, so nothing can show or merge the list of someone who signed out.
function dropIfSignedOut() {
  if (readCookie(SIGNED_OUT_COOKIE) !== '1') return;
  clearGuest();
  document.cookie = `${SWEEP_COOKIE}=1; Max-Age=${30 * 86400}; Path=/; SameSite=Lax`;
  document.cookie = `${SIGNED_OUT_COOKIE}=; Max-Age=0; Path=/`;
}

/** Whether someone has signed out here whose saved pages are not removed yet. */
export function signedOutHere(): boolean {
  dropIfSignedOut();
  return readCookie(SWEEP_COOKIE) === '1';
}
export const clearSignOut = () => void (document.cookie = `${SWEEP_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`);

/** The account the list belongs to, and whether it has said to add the list. */
export type GuestOwner = { id: string; add?: boolean };

export function guestOwner(): GuestOwner | null {
  try {
    return JSON.parse(localStorage.getItem(OWNER_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function saveOwner(owner: GuestOwner) {
  try {
    localStorage.setItem(OWNER_KEY, JSON.stringify(owner));
  } catch {
    // unclaimed: nothing is merged
  }
}

/**
 * The first account that signs in while there is a list owns it: another account on this device,
 * from a second tab say, never gets it. True if the list is this account's.
 */
export function claimGuest(id: string): boolean {
  if (!guestOwner()?.id) saveOwner({ id });
  return guestOwner()?.id === id;
}

/** Remembered, so that a merge cut off by a reload goes on without asking again. */
export const allowGuestMerge = (id: string) => saveOwner({ id, add: true });
