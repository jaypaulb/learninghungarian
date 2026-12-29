/**
 * Provider-agnostic AI adapter. Which model serves a job is decided in routes.ts, and every call
 * is paid for through budget.ts. Backends:
 *  - anthropic      — the Claude API
 *  - openai-compat  — any OpenAI-compatible /v1/chat endpoint (such as Ollama)
 *  - mock           — deterministic, for tests; never a silent fallback in production
 */
import { release, reserve, settle } from './budget';
import { AiUnavailableError, routeFor, type Job, type Route } from './routes';

export { AiUnavailableError };
export { aiAvailable } from './budget';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  provider: string;
}

/** The model answered with nothing, or only part of an answer. */
export class AiReplyError extends Error {
  constructor(stop: string) {
    super(`the model gave no complete reply (${stop})`);
    this.name = 'AiReplyError';
  }
}

interface Reply {
  text: string;
  /** undefined when the provider reported no usage. */
  inputTokens?: number;
  outputTokens?: number;
  stop?: string;
}

// 120s: Ollama cold-loads the model into VRAM on first request (~30-60s
// observed on HAL) before generating. Must stay under the five minutes of budget.ts.
const TIMEOUT_MS = 120_000;

const CUT_OFF = ['max_tokens', 'length', 'refusal', 'content_filter', 'model_context_window_exceeded'];

/** Fixed wording only: a provider's error body or a failed request's message can repeat the key. */
export class AiProviderError extends Error {
  constructor(what: string) {
    super(`the AI provider ${what}`);
    this.name = 'AiProviderError';
  }
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body)
    });
  } catch (e) {
    throw new AiProviderError((e as Error)?.name === 'TimeoutError' ? 'timed out' : 'could not be reached');
  }
  if (!res.ok) throw new AiProviderError(`answered HTTP ${res.status}`);
  return res.json().catch(() => {
    throw new AiProviderError('sent a reply that could not be read');
  });
}

/** The mock's marking: corrects the first word, and "corrects" one that is not in the text. */
function mockMarking(request: string): string {
  const { learnerText, task } = JSON.parse(request);
  const first: string = learnerText.trim().split(/\s+/)[0] ?? '';
  const score = { score: 3, why: 'MOCK_REASON' };
  return JSON.stringify({
    corrections: [
      { original: first, corrected: `${first}!`, reason: 'MOCK_REASON', skill: 'accusative' },
      { original: 'MOCK_NOT_IN_THE_TEXT', corrected: 'x', reason: 'MOCK_REASON', skill: null }
    ],
    praise: 'MOCK_PRAISE',
    ...(task.kind === 'exam' && {
      scores: { formalAccuracy: score, writtenAccuracy: score, vocabulary: score, style: score, communicativeEffectiveness: score }
    })
  });
}

/** The mock's speaking exam: the examiner and the other candidate take turns. */
function mockExamTurn(messages: ChatMessage[]): string {
  return !messages[0].content.includes('only the EXAMINER') && messages.filter((m) => m.role === 'user').length % 2 ? 'PARTNER: MOCK_PARTNER_LINE' : 'EXAMINER: MOCK_EXAMINER_LINE';
}

function mockSpeakingMarks(): string {
  const score = { score: 3, why: 'MOCK_REASON' };
  return JSON.stringify({ formalAccuracy: score, vocabulary: score, style: score, communicativeEffectiveness: score });
}

/** Claude 5 models think unless told otherwise, and only Haiku lets thinking be switched off. */
function claudeThinking({ model, thinking }: Route) {
  if (!/^claude-[a-z]+-5/.test(model)) return {};
  if (thinking === 'off' && model.startsWith('claude-haiku')) return { thinking: { type: 'disabled' } };
  return { output_config: { effort: thinking === 'off' ? 'low' : thinking } };
}

/** What the mock was last given, for tests. */
export let lastMock: { job: Job; messages: ChatMessage[] } | null = null;

async function call(route: Route, messages: ChatMessage[], job: Job): Promise<Reply> {
  if (route.provider === 'mock') {
    const last = messages[messages.length - 1]?.content ?? '';
    lastMock = { job, messages };
    const text =
      job === 'tutor_chat'
        ? `MOCK_TUTOR_REPLY: ${last.slice(0, 60)}`
        : job === 'exam_scoring' && messages[0].content.includes('speaking exam')
          ? mockSpeakingMarks()
          : job === 'writing_feedback' || job === 'exam_scoring'
            ? mockMarking(last)
            : job === 'conversation_turn' && messages[0].content.includes('the PARTNER')
              ? mockExamTurn(messages)
              : `MOCK_REPLY job=${job}\n${last}${job === 'explain_mistake' ? `\n${/Explain in \w+/.exec(messages[0].content) ?? ''}` : ''}`;
    return { text, inputTokens: Math.ceil(last.length / 4), outputTokens: 20 };
  }

  if (route.provider === 'anthropic') {
    const data = await post(
      `${route.baseUrl || 'https://api.anthropic.com/v1'}/messages`,
      { 'x-api-key': process.env.ANTHROPIC_API_KEY!, 'anthropic-version': '2023-06-01' },
      {
        model: route.model,
        max_tokens: route.maxTokens,
        ...claudeThinking(route),
        system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n'),
        messages: messages.filter((m) => m.role !== 'system')
      }
    );
    return {
      text: data.content?.map((c: { text?: string }) => c.text ?? '').join('') ?? '',
      inputTokens: data.usage?.input_tokens,
      outputTokens: data.usage?.output_tokens,
      stop: data.stop_reason
    };
  }

  const data = await post(`${route.baseUrl}/chat/completions`, {}, {
    model: route.model,
    max_tokens: route.maxTokens,
    reasoning_effort: route.thinking === 'off' ? 'none' : route.thinking,
    messages
  });
  return {
    text: data.choices?.[0]?.message?.content ?? '',
    inputTokens: data.usage?.prompt_tokens,
    outputTokens: data.usage?.completion_tokens,
    stop: data.choices?.[0]?.finish_reason
  };
}

/** A token is at least one byte, so the byte count (plus framing) cannot be too low. */
function maxInputTokens(messages: ChatMessage[]): number {
  return messages.reduce((n, m) => n + Buffer.byteLength(m.content) + 16, 100);
}

export async function chat(messages: ChatMessage[], opts: { job: Job }): Promise<ChatResult> {
  const route = routeFor(opts.job);
  if (!route) throw new AiUnavailableError();
  const reservation = await reserve(opts.job, maxInputTokens(messages), route.maxTokens);
  let settled = false;
  try {
    const reply = await call(route, messages, opts.job);
    settled = true;
    // Also for an unusable reply: the provider bills what it generated.
    await settle(reservation, reply.inputTokens, reply.outputTokens);
    if (!reply.text.trim() || CUT_OFF.includes(reply.stop ?? '')) throw new AiReplyError(CUT_OFF.includes(reply.stop ?? '') ? reply.stop! : 'empty');
    return {
      text: reply.text,
      inputTokens: reply.inputTokens ?? 0,
      outputTokens: reply.outputTokens ?? 0,
      provider: route.provider
    };
  } finally {
    if (!settled) await release(reservation);
  }
}
