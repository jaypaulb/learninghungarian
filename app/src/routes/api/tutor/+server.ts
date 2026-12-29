import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { tutorReply } from '#lib/server/ai/tutor.ts';
import { aiAvailable, AiReplyError, AiUnavailableError } from '#lib/server/ai/provider.ts';
import { metered, QuotaError } from '#lib/server/ai/metering.ts';

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  const history = body?.history;
  if (
    !Array.isArray(history) ||
    history.length === 0 ||
    history.length > 30 ||
    !history.every(
      (m) => !!m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.length <= 4000
    )
  ) {
    throw error(400, 'expected { history: [{role: user|assistant, content}] }');
  }

  // Before the quota: a tutor that is off says so, whatever the learner has used today.
  const unavailable = () => json({ error: 'ai_unavailable' }, { status: 503 });
  if (!(await aiAvailable('tutor_chat'))) return unavailable();

  try {
    const userId = locals.user.id;
    const result = await metered(userId, 'tutor_chat', () => tutorReply(userId, history));
    return json({ reply: result.text, provider: result.provider });
  } catch (e) {
    if (e instanceof QuotaError) throw error(429, e.message);
    if (e instanceof AiUnavailableError) return unavailable();
    console.error('tutor error:', e);
    if (e instanceof AiReplyError) throw error(502, 'The tutor could not finish its answer. Try again, or ask something shorter.');
    throw error(502, 'The tutor is unavailable right now — try again in a minute.');
  }
};
