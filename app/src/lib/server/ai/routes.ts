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

export interface Price {
  inPerMTok: number;
  outPerMTok: number;
}

interface Settings {
  routes: Partial<Record<Job, Route | 'none'>>;
  prices: Record<string, Price>;
  cap: number;
  forced?: Route['provider'];
}

/** A message for the log. It names the setting and never repeats its value, which may hold a key. */
class BadSetting extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function jsonObject(name: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(process.env[name] || '{}');
  } catch {
    throw new BadSetting(`${name} is not valid JSON`);
  }
  if (!isObject(value)) throw new BadSetting(`${name} must be a JSON object`);
  return value;
}

function provider(name: unknown, setting: string): Route['provider'] {
  const known = PROVIDERS.find((p) => p === name);
  if (!known) throw new BadSetting(`${setting} names an unknown provider`);
  // A real learner must never get the canned test reply.
  if (known === 'mock' && process.env.NODE_ENV === 'production') throw new BadSetting(`${setting}: mock is for tests only`);
  return known;
}

function route(job: Job, entry: unknown): Route | 'none' {
  if (entry === 'none') return 'none';
  const bad = new BadSetting(`AI_ROUTES: the entry for ${job} is not valid`);
  if (!isObject(entry)) throw bad;
  const { provider: name, model, baseUrl, maxTokens = MAX_TOKENS[job], thinking = 'off', ...rest } = entry as Partial<Route>;
  const known = provider(name, 'AI_ROUTES');
  if (
    Object.keys(rest).length ||
    (model === undefined ? known !== 'mock' : typeof model !== 'string' || !model) ||
    (baseUrl !== undefined && typeof baseUrl !== 'string') ||
    !Number.isInteger(maxTokens) ||
    maxTokens <= 0 ||
    !THINKING.includes(thinking)
  )
    throw bad;
  return { provider: known, model: model ?? 'mock', baseUrl, maxTokens, thinking };
}

function read(): Settings {
  const routes: Settings['routes'] = {};
  for (const [key, entry] of Object.entries(jsonObject('AI_ROUTES'))) {
    const job = JOBS.find((j) => j === key);
    if (!job) throw new BadSetting('AI_ROUTES names an unknown job');
    routes[job] = route(job, entry);
  }
  const prices = jsonObject('AI_PRICES');
  for (const price of Object.values(prices)) {
    const { inPerMTok, outPerMTok } = (isObject(price) ? price : {}) as Partial<Price>;
    if (![inPerMTok, outPerMTok].every((n) => Number.isFinite(n) && n! >= 0))
      throw new BadSetting('AI_PRICES: every model needs inPerMTok and outPerMTok of 0 or more');
  }
  const cap = Number(process.env.AI_MONTHLY_BUDGET_USD || 0);
  if (!Number.isFinite(cap) || cap < 0) throw new BadSetting('AI_MONTHLY_BUDGET_USD is not a number of 0 or more');
  const forced = process.env.AI_PROVIDER ? provider(process.env.AI_PROVIDER, 'AI_PROVIDER') : undefined;
  return { routes, prices: prices as Record<string, Price>, cap, forced };
}

const logged = new Set<string>();

/** The AI settings, or null when anything in them is wrong: a typo must not send a job to a paid model. */
export function settings(): Settings | null {
  try {
    return read();
  } catch (e) {
    if (!(e instanceof BadSetting)) throw e;
    if (!logged.has(e.message)) console.error(`Every AI job is off. ${e.message}.`);
    logged.add(e.message);
    return null;
  }
}

/** The job's route, or null when the job has no model. */
export function routeFor(job: Job): Route | null {
  const config = settings();
  if (!config) return null;
  const entry = config.routes[job] ?? fallback(job, config.forced);
  return entry && entry !== 'none' ? connect(entry) : null;
}

function fallback(job: Job, forced: Route['provider'] | undefined): Route | null {
  const provider =
    forced ??
    (process.env.ANTHROPIC_API_KEY
      ? 'anthropic'
      : process.env.AI_BASE_URL
        ? 'openai-compat'
        : process.env.NODE_ENV === 'production'
          ? null
          : 'mock');
  if (!provider) return null;
  // No default local model: none tested is good enough (docs/ai-bench), so it has to be named.
  const model =
    provider === 'mock' ? 'mock' : process.env.AI_MODEL || (provider === 'anthropic' ? 'claude-sonnet-5-6' : '');
  return model ? { provider, model, maxTokens: MAX_TOKENS[job], thinking: 'off' } : null;
}

/** null when the provider has no address or key. */
function connect(route: Route): Route | null {
  if (route.provider === 'anthropic' && !process.env.ANTHROPIC_API_KEY) return null;
  if (route.provider !== 'openai-compat') return route;
  const baseUrl = route.baseUrl || process.env.AI_BASE_URL;
  return baseUrl ? { ...route, baseUrl } : null;
}
