import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { error } from '@sveltejs/kit';
import * as env from '$app/env/public';
import type { RequestHandler } from './$types';
import { forVoice, withBase } from '#lib/voice.ts';
import { changeAttempt, deadline, getAttempt, requireRunning } from '#lib/server/exams/index.ts';

/**
 * From this server's own disk (the image ships `static/`, and the app runs beside it): asking itself
 * over HTTP would leave through the public address. From the audio host when one is configured.
 */
async function load(src: string): Promise<ArrayBuffer | undefined> {
  const base = env.PUBLIC_AUDIO_BASE_URL;
  if (!base) return readFile(join('static', src.split('?')[0])).then((b) => new Uint8Array(b).buffer, () => undefined);
  const res = await fetch(withBase(src, base)).catch(() => undefined);
  return res?.ok ? res.arrayBuffer() : undefined;
}

// The page never gets a recording's address: the clip comes through here, one counted play at a time.
export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.user) error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  if (!body || typeof body.attemptId !== 'string' || !Number.isInteger(body.part)) {
    error(400, 'expected { attemptId, sectionId, part, voice }');
  }
  const { state } = await getAttempt(locals.user.id, params.examId, body.attemptId);
  const part = state.paper.sections.find((s) => s.id === body.sectionId)?.payload.parts?.[body.part];
  if (!part?.audioUrl) error(400, 'no such recording');

  // Load first: a play is only spent once there is something to send.
  const bytes = await load(forVoice(part.audioUrl, body.voice === 'm' ? 'm' : 'f'));
  if (!bytes) error(502, 'The recording could not be loaded. This did not use up a play.');

  const { value: used } = await changeAttempt(locals.user.id, params.examId, body.attemptId, (attempt, section) => {
    requireRunning(attempt.state, section, body.sectionId);
    // The grace after zero is for handing in, not for listening.
    if (Date.now() > deadline(attempt.state, section)!) error(409, 'This section is closed');
    const key = `${section.id}:${body.part}`;
    const n = attempt.state.plays[key] ?? 0;
    if (n >= (part.plays ?? 2)) error(403, 'No plays left for this recording');
    return (attempt.state.plays[key] = n + 1);
  });

  return new Response(bytes, {
    headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Plays-Used': String(used) }
  });
};
