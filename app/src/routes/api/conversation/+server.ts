import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { isSwitchedOff } from '#lib/features.ts';
import { learnerTurns, MAX_LEARNER_CHARS } from '#lib/conversation.ts';
import { AiReplyError, AiUnavailableError } from '#lib/server/ai/provider.ts';
import {
  addWord,
  conversationAvailable,
  ConversationError,
  findScenario,
  findSession,
  finish,
  openSession,
  say
} from '#lib/server/ai/conversation.ts';
import { QuotaError } from '#lib/server/ai/metering.ts';
import { record, tooMany } from '#lib/server/auth/rate-limit.ts';

const session = { sessionId: z.guid() };
const wire = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('say'),
    ...session,
    scenarioId: z.string().max(60),
    n: z.number().int().min(0).max(20),
    text: z.string(),
    spoken: z.boolean().default(false)
  }),
  z.object({ action: z.literal('start'), ...session, scenarioId: z.string().max(60) }),
  z.object({ action: z.literal('finish'), ...session }),
  z.object({ action: z.literal('addWord'), ...session, itemId: z.string().max(200) })
]);

export const POST: RequestHandler = async ({ locals, request }) => {
  if (isSwitchedOff('/speak')) throw error(404, 'Not found');
  if (!locals.user) throw error(401, 'Not signed in');
  const userId = locals.user.id;
  const parsed = wire.safeParse(await request.json().catch(() => null));
  if (!parsed.success) throw error(400, 'expected { action: start|say|finish|addWord, sessionId, ... }');
  const body = parsed.data;

  try {
    const stored = body.action === 'finish' || body.action === 'addWord';
    const found = stored ? await findSession(userId, body.sessionId) : undefined;
    if (stored && !found) throw error(404, 'This conversation was not found.');
    if (body.action === 'addWord') {
      await addWord(userId, found!, body.itemId);
      return json({ ok: true });
    }

    if (body.action === 'start') {
      const scenario = await findScenario(body.scenarioId);
      if (!scenario) throw error(404, 'unknown scenario');
      if (!(await conversationAvailable())) throw new AiUnavailableError();
      await openSession(userId, scenario, body.sessionId);
      return json({ ok: true });
    }

    // Everything below may call a model.
    const key = `conversation:${userId}`;
    if (tooMany(key, 30, 60_000)) throw error(429, 'Too many requests. Wait a minute and try again.');
    record(key);

    if (body.action === 'finish') {
      if (!learnerTurns(found!.transcript)) throw error(400, 'Say something first.');
      const scenario = (await findScenario(found!.scenarioId))!;
      return json({ feedback: await finish(userId, scenario, found!) });
    }

    const text = body.text.replace(/\s+/g, ' ').trim();
    if (!text || /[\p{Cc}\p{Cs}]/u.test(text)) throw error(400, 'Write something first.');
    // Before the session and before any money is reserved.
    if (text.length > MAX_LEARNER_CHARS) throw error(413, `A line can have at most ${MAX_LEARNER_CHARS} characters.`);
    const scenario = await findScenario(body.scenarioId);
    if (!scenario) throw error(404, 'unknown scenario');
    if (!(await conversationAvailable())) throw new AiUnavailableError();
    return json(await say(userId, scenario, { ...body, text }));
  } catch (e) {
    if (e instanceof ConversationError) throw error(e.status, e.message);
    if (e instanceof QuotaError) throw error(429, e.message);
    if (e instanceof AiUnavailableError) return json({ error: 'ai_unavailable', message: 'Conversation practice is switched off at the moment.' }, { status: 503 });
    if (e && typeof e === 'object' && 'status' in e) throw e;
    console.error('conversation error:', e);
    if (e instanceof AiReplyError) throw error(502, 'The answer was not finished. Try again.');
    throw error(502, 'The other side is not answering right now. Try again in a minute.');
  }
};
