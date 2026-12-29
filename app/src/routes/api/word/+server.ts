import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { record, tooMany } from '#lib/server/auth/rate-limit.ts';
import { resolve } from '#lib/server/dict/lookup.ts';
import { wordMedia } from '#lib/server/dict/media.ts';
import { entryPath } from '#lib/word/entry.ts';
import { wordStates } from '#lib/server/words/state.ts';

export const _MAX_CONTEXT = 500;
export const _PER_MINUTE = 120;

/**
 * Public and read-only: `?form=házban&context=<sentence>&offset=<index of the form in it>`.
 * A signed-in learner also gets `learner`, their own state of each word in the answer: it is added
 * here, never to what `resolve` remembers, and such a reply is not to be cached.
 */
export const GET: RequestHandler = async ({ url, getClientAddress, locals, setHeaders }) => {
  const key = `word:${getClientAddress()}`;
  if (tooMany(key, _PER_MINUTE, 60_000)) error(429, 'Too many look-ups. Try again in a minute.');
  record(key);

  const form = url.searchParams.get('form')?.trim();
  const context = url.searchParams.get('context') || undefined;
  const offset = url.searchParams.get('offset') ?? undefined;
  // As the language service: no control characters or line separators (Postgres refuses the zero byte).
  const control = /[\p{Cc}\p{Zl}\p{Zp}]/u;
  if (!form || form.length > 100 || control.test(form)) error(400, 'Give one word as `form`');
  if (context && (context.length > _MAX_CONTEXT || control.test(context)))
    error(400, `The context is one line of at most ${_MAX_CONTEXT} characters`);
  if (offset !== undefined && !/^\d{1,4}$/.test(offset)) error(400, '`offset` is a position in the context');

  const word = await resolve(form, context, offset === undefined ? undefined : Number(offset), () => {
    const nlp = `${key}:nlp`;
    if (tooMany(nlp, 30, 60_000)) error(429, 'Too many sentence analyses. Try again in a minute.');
    record(nlp);
  });
  if (!word.found) return json({ found: false, form });
  const ids = [...new Set([word.entryId, ...word.candidates.map((c) => c.entryId)].filter((id) => id !== null))];
  const media = await wordMedia(ids);
  let learner;
  if (locals.user) {
    learner = await wordStates(locals.user.id, ids);
    setHeaders({ 'cache-control': 'private, no-store' });
  }
  return json({
    ...(learner && { learner }),
    media,
    ...word,
    form,
    glosses: word.glosses.slice(0, 3),
    // An unresolved form's page is not a headword to send a learner to.
    entryPath: word.source === 'auto' || word.formOf ? null : entryPath(word.lemma),
    candidates: word.candidates.map((c) => ({ ...c, glosses: c.glosses.slice(0, 3), entryPath: c.formOf ? null : entryPath(c.lemma) }))
  });
};
