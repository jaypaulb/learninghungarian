import { invalidateAll } from '$app/navigation';
import { GUEST_BATCH } from '#lib/guest-progress.ts';
import { alone, type Waiting } from '#lib/offline/db.ts';
import { forget, keep, waiting } from '#lib/offline/queue.ts';
import { get } from 'svelte/store';
import { offline, unsaved } from '#lib/offline/status.ts';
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
/** What could be neither sent nor kept on the device, by its event id. Tried again while this page is open. */
const held = new Map<string, Waiting>();
const HELD_RETRY = 15_000;
let again: ReturnType<typeof setTimeout> | undefined;

function hold(event: Waiting) {
  held.set(event.eventId, event);
  unsaved.set(held.size);
  again ??= setTimeout(async () => {
    again = undefined;
    await sendWaiting(event.accountId);
    const [next] = held.values();
    if (next) hold(next);
  }, HELD_RETRY);
}

function release(eventId: string) {
  if (held.delete(eventId)) unsaved.set(held.size);
}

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
 * server has given its verdict, so neither a lost connection nor a reload loses it (`sendWaiting`). One
 * that cannot be kept there (no room, or offline reviews switched off) is held by this page, which says so. A
 * refusal is final (4xx, such as 409 when another account is signed in now, or the exercise has left the
 * lesson): the answer is dropped. After a 409 the page's data is loaded again, so that it shows the
 * account and exercises there are now. `stored` gets the reply when this page's own request succeeds.
 */
export const sendAnswer = (url: string, body: AnswerEvent & Record<string, unknown>, stored?: (res: Response) => void): Promise<void> =>
  track(deliver(url, body, stored));

async function deliver(url: string, body: AnswerEvent & Record<string, unknown>, stored?: (res: Response) => void): Promise<void> {
  const { eventId, accountId } = body;
  inFlight.add(eventId);
  const event = accountId ? { eventId, accountId, url, body, at: Date.now() } : null; // a visitor's is kept in guest-progress.ts
  // Not waited for: a browser that keeps nothing, or is slow about it, must not hold up the answer.
  const kept = event ? keep(event).then(() => true, () => false) : Promise.resolve(false);
  // Leave a disconnected review to the normal reconnect flush, including when it comes back immediately.
  if (event && url === '/api/review' && get(offline) && await kept) {
    inFlight.delete(eventId);
    left = true;
    if (navigator.onLine) void sendWaiting(event.accountId);
    return;
  }
  let settled = false;
  const failed = async () => {
    if (!(await kept) && event && !settled) hold(event);
  };
  settled = await send(url, body, failed, stored);
  if (settled) release(eventId);
  else await failed();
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
async function send(url: string, body: unknown, failed: () => void, stored?: (res: Response) => void): Promise<boolean> {
  for (let retry = 0; ; retry++) {
    const res = await post(url, body);
    if (res?.status === 409) {
      await invalidateAll();
      return true;
    }
    if (res?.ok) stored?.(res);
    if (res && res.status < 500) return !LATER.includes(res.status);
    failed();
    if (retry === RETRIES) return false;
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** retry));
  }
}

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);

let flushing: Promise<boolean> | undefined;
/** The one more that was asked for while `flushing` was under way. */
let after: Promise<boolean> | undefined;

/**
 * Sends what this account did while there was no connection, or that a reload cut off, one tab at a time.
 * Everything may be sent more than once: the server counts an event once. True if something was sent.
 * Asked for while one is under way, it sends once more after that one, which may have begun before what
 * the caller knows of: the connection came back, or an answer was stored.
 */
export const sendWaiting = (accountId: string): Promise<boolean> => {
  const start = () =>
    (flushing = track(
      alone('lh-send', () => flush(accountId))
        .catch(() => false)
        .finally(() => (flushing = undefined))
    ));
  if (!flushing) return start();
  return (after ??= flushing.then(async (sent) => {
    after = undefined;
    return (await (flushing ?? start())) || sent;
  }));
};

async function flush(accountId: string): Promise<boolean> {
  const stored = await waiting(accountId).catch(() => []); // this browser keeps nothing
  const events = [...stored, ...[...held.values()].filter((e) => e.accountId === accountId)].filter((e) => !inFlight.has(e.eventId));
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
      const ids = batch.events.map((e) => e.eventId);
      ids.forEach(release);
      await forget(ids).catch(() => {}); // sent once more at worst
      sent ||= res.ok;
    }
  }
  // There may be room on the device by now.
  for (const e of [...held.values()]) await keep(e).then(() => release(e.eventId), () => {});
  return sent;
}
