import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { record, tooMany } from '$lib/server/auth/rate-limit';
import { resolve } from '$lib/server/dict/lookup';

export const _MAX_CONTEXT = 500;
export const _PER_MINUTE = 120;

const entryPath = (lemma: string) => `/dictionary/${encodeURIComponent(lemma)}`;

/** Public and read-only: `?form=házban&context=<sentence>&offset=<index of the form in it>`. */
export const GET: RequestHandler = async ({ url, getClientAddress }) => {
  const key = `word:${getClientAddress()}`;
  if (tooMany(key, _PER_MINUTE, 60_000)) error(429, 'Too many look-ups. Try again in a minute.');
  record(key);

  const form = url.searchParams.get('form')?.trim();
  const context = url.searchParams.get('context') || undefined;
  const offset = url.searchParams.get('offset') ?? undefined;
  // Control characters: Postgres refuses the zero byte.
  if (!form || form.length > 100 || /\p{Cc}/u.test(form)) error(400, 'Give one word as `form`');
  if (context && context.length > _MAX_CONTEXT) error(400, `The context is longer than ${_MAX_CONTEXT} characters`);
  if (offset !== undefined && !/^\d{1,4}$/.test(offset)) error(400, '`offset` is a position in the context');

  const word = await resolve(form, context, offset === undefined ? undefined : Number(offset));
  if (!word.found) return json({ found: false, form });
  return json({
    ...word,
    form,
    glosses: word.glosses.slice(0, 3),
    entryPath: word.source === 'auto' ? null : entryPath(word.lemma),
    candidates: word.candidates.map((c) => ({ ...c, glosses: c.glosses.slice(0, 3), entryPath: entryPath(c.lemma) }))
  });
};
