import { error } from '@sveltejs/kit';
import { z } from 'zod';
import { senseKey } from '$lib/engine/reader';
import { liveWord, TooManyWords } from './state';

export const MAX_SENSE_KEY = 200;
/** Postgres `integer`. */
const MAX_ID = 2 ** 31 - 1;

export async function wordOf(entryId: unknown) {
  if (typeof entryId !== 'number' || !Number.isInteger(entryId) || entryId < 1 || entryId > MAX_ID)
    error(400, '`entryId` is the number of a dictionary word');
  const word = await liveWord(entryId);
  if (!word) error(404, 'No such word');
  return word;
}

/** The sense as it is stored: one line, lower case, single spaces. */
function senseKeyOf(value: unknown): string {
  if (value === undefined) return '';
  // No control characters (Postgres refuses the zero byte) and no half of a surrogate pair.
  if (typeof value !== 'string' || value.length > MAX_SENSE_KEY || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value))
    error(400, `\`senseKey\` is one line of at most ${MAX_SENSE_KEY} characters`);
  return senseKey(value);
}

/** Made on the device, once for each thing the learner did. */
function eventIdOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const { success, data } = z.string().uuid().safeParse(value);
  if (!success) error(400, '`eventId` is a UUID');
  return data;
}

/** The JSON of a request, or null. The server's own size limit (BODY_SIZE_LIMIT, 512 kB) shows while reading: its 413 is kept. */
export const jsonBody = (request: Request) =>
  request.json().catch((e) => {
    if (e?.status === 413) throw e;
    return null;
  });

/** The signed-in learner and the fields of a POST to /api/words/*. */
export async function wordRequest(locals: App.Locals, request: Request) {
  if (!locals.user) error(401, 'Sign in to keep your words');
  const body = await jsonBody(request);
  const word = await wordOf(body?.entryId);
  return { userId: locals.user.id, word, senseKey: senseKeyOf(body.senseKey), known: body.known as unknown, eventId: eventIdOf(body.eventId) };
}

export async function bounded(write: Promise<void>): Promise<void> {
  try {
    await write;
  } catch (e) {
    if (e instanceof TooManyWords) error(422, 'You have saved as many words as an account can hold');
    throw e;
  }
}
