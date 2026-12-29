import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { DayLimitError, MAX_SPEAK_CHARS, speak } from '#lib/server/speech/tts.ts';
import { record, tooMany } from '#lib/server/auth/rate-limit.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  // Line breaks are normal in a reply. The model acts out [tags] instead of reading them.
  const text = typeof body?.text === 'string' ? body.text.replace(/[\s<>[\]]+/g, ' ').trim() : '';
  const voice = (['f', 'm'] as const).find((v) => v === body?.voice);
  if (!/[\p{L}\p{N}]/u.test(text) || /[\p{Cc}\p{Cs}]/u.test(text) || !voice) {
    throw error(400, 'expected { text, voice: f|m }');
  }
  if (text.length > MAX_SPEAK_CHARS) throw error(413, `text is longer than ${MAX_SPEAK_CHARS} characters`);

  const key = `speak:${locals.user.id}`;
  if (tooMany(key, 60, 60_000)) throw error(429, 'Too many requests. Wait a minute and try again.');
  record(key);

  const audio = await speak(text, voice, locals.user.id).catch((e) => {
    if (e instanceof DayLimitError) throw error(429, 'You have used today’s allowance of spoken replies. The text is still here, and there is more tomorrow.');
    console.error('tts error:', e);
    throw error(503, 'Spoken replies are unavailable right now.');
  });
  return new Response(audio, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, no-store' } });
};
