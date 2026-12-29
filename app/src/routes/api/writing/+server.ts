import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { readEventOptions } from '#lib/server/progress/attempt-log.ts';
import { findPrompt } from '#lib/server/writing/prompts.ts';
import { SubmissionLimitError, submitWriting } from '#lib/server/writing/submissions.ts';
import { isSwitchedOff } from '#lib/features.ts';
import { DAILY_SUBMISSIONS, MAX_CHARS, UNWRITABLE } from '#lib/writing.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
  if (isSwitchedOff('/write')) throw error(404, 'Not found');
  if (!locals.user) throw error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  const prompt = typeof body?.promptId === 'string' ? findPrompt(body.promptId) : undefined;
  const text = typeof body?.text === 'string' ? body.text.replace(/\r\n?/g, '\n').trim() : '';
  if (!prompt || !text) throw error(400, 'expected { promptId, text, eventId }');
  if (UNWRITABLE.test(text)) throw error(400, 'The text holds characters that cannot be saved. Type it again, or paste it as plain text.');
  // Before anything is saved or any money reserved.
  if (text.length > MAX_CHARS) throw error(400, `The text is longer than ${MAX_CHARS} characters.`);
  const event = readEventOptions(body, locals.user.id);
  if (!event.eventId) throw error(400, 'expected { promptId, text, eventId }');
  try {
    // The text is the submission's, not the event's: the log keeps no second copy.
    const id = await submitWriting(locals.user.id, prompt, text, { ...event, eventId: event.eventId, answerText: undefined }, body.ai === true);
    return json({ id });
  } catch (e) {
    if (e instanceof SubmissionLimitError) {
      throw error(429, `You have sent ${DAILY_SUBMISSIONS} texts today, which is the limit. Come back tomorrow.`);
    }
    throw e;
  }
};
