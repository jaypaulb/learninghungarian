import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isSwitchedOff } from '#lib/features.ts';
import { conversationAvailable, hasOpenSession } from '#lib/server/ai/conversation.ts';
import { readRecording, refuseLargeRecording } from '#lib/server/speech/recording.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
  if (isSwitchedOff('/speak')) throw error(404, 'Not found');
  if (!locals.user) throw error(401, 'Not signed in');
  refuseLargeRecording(request);
  if (!(await conversationAvailable()) || !(await hasOpenSession(locals.user.id))) {
    throw error(409, 'There is no conversation to use a recording in.');
  }
  return json({ transcript: await readRecording(locals.user.id, request) });
};
