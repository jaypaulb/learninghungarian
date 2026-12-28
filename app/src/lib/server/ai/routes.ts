/**
 * Which model each AI job may use. The default for every job is none (AI off).
 * AI_ROUTES names a route per job; a job it does not list falls back to the single-provider
 * variables (AI_PROVIDER, ANTHROPIC_API_KEY, AI_BASE_URL, AI_MODEL). See docs/ai-routing.md.
 */
export const JOBS = ['tutor_chat', 'explain_mistake', 'writing_feedback', 'conversation_turn', 'exam_scoring'] as const;
export type Job = (typeof JOBS)[number];

const PROVIDERS = ['anthropic', 'openai-compat', 'mock'] as const;
const THINKING = ['off', 'low', 'medium', 'high'] as const;

export interface Route {
  provider: (typeof PROVIDERS)[number];
  model: string;
  baseUrl?: string;
  maxTokens: number;
  thinking: (typeof THINKING)[number];
}

export class AiUnavailableError extends Error {
  constructor(readonly reason: 'not_configured' | 'budget' | 'no_price' = 'not_configured') {
    super(`AI is unavailable: ${reason}`);
    this.name = 'AiUnavailableError';
  }
}

// Ceilings, not targets: hosted models count their thinking against them.
const MAX_TOKENS: Record<Job, number> = {
  tutor_chat: 2000,
  explain_mistake: 1500,
  writing_feedback: 4000,
  conversation_turn: 1000,
  exam_scoring: 4000
};

/** The job's route, or null when the job has no model. */
export function routeFor(job: Job): Route | null {
  let entry: unknown;
  try {
    const table = JSON.parse(process.env.AI_ROUTES || '{}');
    const unknown = Object.keys(table).filter((k) => !(JOBS as readonly string[]).includes(k));
    if (unknown.length) throw new Error(`unknown job ${unknown.join(', ')}`);
    entry = table[job];
  } catch (e) {
    // A typo must not send a job to a different, possibly paid, model.
    console.error('AI_ROUTES is invalid, so every AI job is off:', e);
    return null;
  }
  return entry === undefined ? fallback(job) : parse(job, entry);
}

function parse(job: Job, entry: unknown): Route | null {
  if (entry === 'none') return null;
  const { provider, model, baseUrl, maxTokens = MAX_TOKENS[job], thinking = 'off' } = (entry ?? {}) as Partial<Route>;
  if (
    !PROVIDERS.includes(provider!) ||
    (provider !== 'mock' && (typeof model !== 'string' || !model)) ||
    !Number.isInteger(maxTokens) ||
    maxTokens <= 0 ||
    !THINKING.includes(thinking)
  ) {
    console.error(`AI_ROUTES: the entry for ${job} is invalid, so the job is off`);
    return null;
  }
  return connect({ provider: provider!, model: model || 'mock', baseUrl, maxTokens, thinking });
}

function fallback(job: Job): Route | null {
  const forced = process.env.AI_PROVIDER as Route['provider'];
  const provider = PROVIDERS.includes(forced)
    ? forced
    : process.env.ANTHROPIC_API_KEY
      ? 'anthropic'
      : process.env.AI_BASE_URL
        ? 'openai-compat'
        : // A real learner must never get the canned test reply.
          process.env.NODE_ENV === 'production'
          ? null
          : 'mock';
  if (!provider) return null;
  // No default local model: none tested is good enough (docs/ai-bench), so it has to be named.
  const model =
    provider === 'mock' ? 'mock' : process.env.AI_MODEL || (provider === 'anthropic' ? 'claude-sonnet-5-6' : '');
  return model ? connect({ provider, model, maxTokens: MAX_TOKENS[job], thinking: 'off' }) : null;
}

/** null when the provider has no address or key. */
function connect(route: Route): Route | null {
  if (route.provider === 'anthropic' && !process.env.ANTHROPIC_API_KEY) return null;
  if (route.provider !== 'openai-compat') return route;
  const baseUrl = route.baseUrl || process.env.AI_BASE_URL;
  return baseUrl ? { ...route, baseUrl } : null;
}
