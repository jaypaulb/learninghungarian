import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { AiReplyError, AiUnavailableError } from '#lib/server/ai/provider.ts';
import { ConversationError } from '#lib/server/ai/conversation.ts';
import { QuotaError } from '#lib/server/ai/metering.ts';
import { record, tooMany } from '#lib/server/auth/rate-limit.ts';
import { nextStage, sayInExam } from '#lib/server/exams/speaking.ts';
import { readEventOptions } from '#lib/server/progress/attempt-log.ts';

const at = { attemptId: z.string().max(40), sectionId: z.string().max(100), accountId: z.string().optional() };
const wire = z.discriminatedUnion('action', [
  z.object({ action: z.literal('say'), ...at, stage: z.number().int().min(0).max(10), n: z.number().int().min(0).max(100), text: z.string(), spoken: z.boolean() }),
  z.object({ action: z.literal('next'), ...at, from: z.number().int().min(0).max(10) })
]);

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.user) error(401, 'Not signed in');
  const userId = locals.user.id;
  const parsed = wire.safeParse(await request.json().catch(() => null));
  if (!parsed.success) error(400, 'expected { action: say|next, attemptId, sectionId, ... }');
  const body = parsed.data;
  readEventOptions(body, userId); // 409 for a line said in another account

  if (body.action === 'next') return json(await nextStage(userId, params.examId, body.attemptId, body));

  const text = body.text.replace(/\s+/g, ' ').trim();
  if (!text || /[\p{Cc}\p{Cs}]/u.test(text)) error(400, 'Write something first.');
  const key = `conversation:${userId}`; // one allowance with /speak
  if (tooMany(key, 30, 60_000)) error(429, 'Too many requests. Wait a minute and try again.');
  record(key);
  try {
    return json(await sayInExam(userId, params.examId, body.attemptId, { ...body, text }));
  } catch (e) {
    if (e instanceof ConversationError) error(e.status, e.message);
    if (e instanceof QuotaError) error(429, e.message);
    if (e instanceof AiUnavailableError) return json({ error: 'ai_unavailable', message: 'The AI examiner is switched off at the moment.' }, { status: 503 });
    if (e && typeof e === 'object' && 'status' in e) throw e;
    console.error('exam speaking error:', e);
    if (e instanceof AiReplyError) error(502, 'The answer was not finished. Try again.');
    error(502, 'The examiner is not answering right now. Try again in a minute.');
  }
};
