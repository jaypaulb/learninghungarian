import { invalidateAll } from '$app/navigation';
import { GUEST_BATCH } from '$lib/guest-progress';
import { forget, keep, waiting } from '$lib/offline/queue';
import type { SelfGrade } from './scheduler';

/**
 * Made once, when the learner answers. The server stores an event id once per user.
 * `accountId` is the account the answer was given in, if any. The browser may hold another account's
 * session by the time the event is sent; the server then refuses it. Store it with the event.
 */
export type AnswerEvent = { eventId: string; occurredAt: string; accountId?: string; selfGraded?: SelfGrade };

export const newAnswerEvent = (accountId?: string): AnswerEvent => ({
  accountId,
  eventId: crypto.randomUUID(),
  occurredAt: new Date().toISOString()
});

const RETRIES = 3;
const sending = new Set<Promise<unknown>>();
/** Being sent by this page now, so `sendWaiting` leaves them alone. */
const inFlight = new Set<string>();
let left = false; // one of this page's answers could not be sent

/** Settles when every answer given so far has been stored or put aside, or after five seconds. */
export const answersSent = () =>
  Promise.race([Promise.all(sending), ...(sending.size ? [new Promise((resolve) => setTimeout(resolve, 5000))] : [])]);

function track<T>(work: Promise<T>): Promise<T> {
  const sent = work.finally(() => sending.delete(sent));
  sending.add(sent);
  return sent;
}

/**
 * Post an answer in the background. If the request fails it is sent again with the same event, so
 * an answer that did arrive is not counted twice. A learner's answer is also kept on the device until the
 * server has given its verdict, so neither a lost connection nor a reload loses it (`sendWaiting`). A
 * refusal is final (4xx, such as 409 when another account is signed in now, or the exercise has left the
 * lesson): the answer is dropped. After a 409 the page's data is loaded again, so that it shows the
 * account and exercises there are now.
 */
export const sendAnswer = (url: string, body: AnswerEvent & Record<string, unknown>): Promise<void> => track(deliver(url, body));

async function deliver(url: string, body: AnswerEvent & Record<string, unknown>): Promise<void> {
  const { eventId, accountId } = body;
  inFlight.add(eventId);
  // Not waited for: a browser that keeps nothing, or is slow about it, must not hold up the answer.
  const kept = accountId ? keep({ eventId, accountId, url, body, at: Date.now() }).then(() => true, () => false) : Promise.resolve(false);
  const settled = await send(url, body);
  if (settled) kept.then((is) => (is ? forget([eventId]) : undefined)).catch(() => {}); // sent once more at worst
  inFlight.delete(eventId);
  if (!settled) left = true;
  else if (left && accountId) {
    left = false;
    void sendWaiting(accountId);
  }
}

/** A refusal that says nothing about the answer itself: signed out, too many, or the site is set up wrongly. */
const LATER = [401, 403, 408, 429];

/** True if there is nothing more to do about it: it is stored, or refused for good. */
async function send(url: string, body: unknown): Promise<boolean> {
  for (let retry = 0; ; retry++) {
    const res = await post(url, body);
    if (res?.status === 409) {
      await invalidateAll();
      return true;
    }
    if (res && res.status < 500) return !LATER.includes(res.status);
    if (retry === RETRIES) return false;
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** retry));
  }
}

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);

let flushing: Promise<boolean> | undefined;

/**
 * Sends what this account did while there was no connection, or that a reload cut off. Everything may be
 * sent more than once: the server counts an event once. True if something was sent.
 */
export const sendWaiting = (accountId: string): Promise<boolean> =>
  (flushing ??= track(
    flush(accountId)
      .catch(() => false) // this browser keeps nothing
      .finally(() => (flushing = undefined))
  ));

async function flush(accountId: string): Promise<boolean> {
  const events = (await waiting(accountId)).filter((e) => !inFlight.has(e.eventId));
  // The merge address takes answers to exercises, many at once, also to one that has been retired since.
  const exercises = events.filter((e) => e.url === '/api/attempts' && e.body.exerciseId);
  const batches = events.filter((e) => !exercises.includes(e)).map((e) => ({ events: [e], url: e.url, body: e.body as unknown }));
  const merge = (some: typeof events) => ({ events: some, url: '/api/progress/merge', body: { accountId, events: some.map((e) => e.body) } });
  for (let i = 0; i < exercises.length; i += GUEST_BATCH) batches.push(merge(exercises.slice(i, i + GUEST_BATCH)));

  let sent = false;
  for (let batch = batches.shift(); batch; batch = batches.shift()) {
    const res = await post(batch.url, batch.body);
    // No connection, or this account is not the one signed in now: all of it stays for later.
    if (!res || [401, 409, 412].includes(res.status)) break;
    if (res.status >= 500 || LATER.includes(res.status)) continue;
    // One that the server cannot read must not hold back the others.
    if (res.status === 400 && batch.events.length > 1) batches.push(...batch.events.map((e) => merge([e])));
    else {
      await forget(batch.events.map((e) => e.eventId));
      sent ||= res.ok;
    }
  }
  return sent;
}
