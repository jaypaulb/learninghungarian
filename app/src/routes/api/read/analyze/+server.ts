import { error, isHttpError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isSwitchedOff } from '#lib/features.ts';
import { PASTE_MAX, PASTES_PER_HOUR, TOO_LONG } from '#lib/read/paste.ts';
import { record, tooMany } from '#lib/server/auth/rate-limit.ts';
import { analyzeText, pasteAvailable } from '#lib/server/read/paste.ts';

const UNAVAILABLE = 'Your text could not be read just now. It is still in the box: try again in a few minutes.';

/** Never log the request, or an error's message: either may hold the learner's text. */
export const POST: RequestHandler = async ({ request, locals, setHeaders }) => {
  if (isSwitchedOff('/read')) error(404, 'Not found');
  const user = locals.user?.id;
  if (!user) error(401, 'Sign in to read your own text.');
  setHeaders({ 'cache-control': 'private, no-store' });
  if (!(await pasteAvailable())) error(503, 'Reading your own text is not switched on just now.');

  // A parse error quotes what it could not parse, so it is dropped here.
  const body = await request.json().catch(() => null);
  const given: unknown = body?.text;
  if (typeof given !== 'string' || !given.trim()) error(400, 'Paste some Hungarian text first.');
  if (given.length > PASTE_MAX) error(413, TOO_LONG);
  // Same length, so that the offsets fit the learner's text: no lone surrogates, no control characters.
  const text = given.toWellFormed().replace(/[^\P{Cc}\n]/gu, ' ');

  const key = `paste:${user}`;
  if (tooMany(key, PASTES_PER_HOUR, 60 * 60_000))
    error(429, `You can have ${PASTES_PER_HOUR} texts read in an hour. Your text is still in the box: try again later.`);
  record(key);

  try {
    return json(await analyzeText(user, text));
  } catch (err) {
    if (isHttpError(err)) throw err;
    // Only what cannot quote the text: the kind of error, the database's code, the service's status.
    const e = err as { name?: string; message?: string; cause?: { code?: string } };
    console.error('reading a pasted text failed:', e.name, e.cause?.code ?? '', /^nlp HTTP \d+/.exec(e.message ?? '')?.[0] ?? '');
    error(503, UNAVAILABLE);
  }
};
