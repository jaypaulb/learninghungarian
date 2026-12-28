import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { explainMistake, findMistake, MAX_ANSWER } from '$lib/server/ai/explain';
import { aiAvailable, AiReplyError, AiUnavailableError } from '$lib/server/ai/provider';
import { checkQuota, recordUsage, QuotaError } from '$lib/server/ai/metering';

/** The explanation is returned and not stored. */
export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const body = await request.json().catch(() => null);
  const { exerciseId, answer, result } = body ?? {};
  if (
    typeof exerciseId !== 'string' ||
    exerciseId.length > 200 ||
    typeof answer !== 'string' ||
    answer.length > MAX_ANSWER ||
    (result !== 'wrong' && result !== 'accent')
  ) {
    throw error(400, `expected { exerciseId, answer (up to ${MAX_ANSWER} characters), result: wrong|accent }`);
  }

  const unavailable = () => json({ error: 'ai_unavailable' }, { status: 503 });
  if (!(await aiAvailable('explain_mistake'))) return unavailable();

  try {
    await checkQuota(locals.user.id);
    const mistake = await findMistake(locals.user.id, exerciseId, answer, result);
    if (!mistake) throw error(403, 'Answer the exercise first.');
    const reply = await explainMistake(locals.user.id, mistake);
    await recordUsage(locals.user.id, 'explain_mistake', reply.inputTokens, reply.outputTokens);
    return json({ explanation: reply.text, followUp: await aiAvailable('tutor_chat') });
  } catch (e) {
    if (e instanceof QuotaError) throw error(429, e.message);
    if (e instanceof AiUnavailableError) return unavailable();
    if (e instanceof AiReplyError) throw error(502, 'The tutor could not finish its answer. Try again.');
    if ((e as { status?: number }).status) throw e;
    console.error('explain error:', e);
    throw error(502, 'The tutor is unavailable right now.');
  }
};
