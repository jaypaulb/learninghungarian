import { invalidateAll } from '$app/navigation';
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
const sending = new Set<Promise<void>>();

/** Settles when every answer given so far has been stored or given up, or after five seconds. */
export const answersSent = () =>
  Promise.race([Promise.all(sending), ...(sending.size ? [new Promise((resolve) => setTimeout(resolve, 5000))] : [])]);

/**
 * Post an answer in the background. If the request fails it is sent again with the same event, so
 * an answer that did arrive is not counted twice. A refusal is final (4xx, such as
 * 409 when another account is signed in now, or the exercise has left the lesson): the answer is
 * dropped. After a 409 the page's data is loaded again, so that it shows the account and exercises
 * there are now.
 */
export function sendAnswer(url: string, body: AnswerEvent & Record<string, unknown>): Promise<void> {
  const sent = send(url, body).finally(() => sending.delete(sent));
  sending.add(sent);
  return sent;
}

async function send(url: string, body: unknown): Promise<void> {
  for (let retry = 0; ; retry++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).catch(() => null);
    if (res?.status === 409) return invalidateAll();
    if ((res && res.status < 500) || retry === RETRIES) return;
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** retry));
  }
}
