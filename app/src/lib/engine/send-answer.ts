/** Made once, when the learner answers. The server stores an event id once per user. */
export type AnswerEvent = { eventId: string; occurredAt: string };

export const newAnswerEvent = (): AnswerEvent => ({
  eventId: crypto.randomUUID(),
  occurredAt: new Date().toISOString()
});

const RETRIES = 3;

/**
 * Post an answer in the background. If the request fails it is sent again with the same event, so
 * an answer that did arrive is not counted twice. A refusal (4xx) is final.
 */
export async function sendAnswer(url: string, body: AnswerEvent & Record<string, unknown>): Promise<void> {
  for (let retry = 0; ; retry++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).catch(() => null);
    if ((res && res.status < 500) || retry === RETRIES) return;
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** retry));
  }
}
