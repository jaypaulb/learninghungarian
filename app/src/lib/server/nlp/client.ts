/**
 * Client for the language service in services/nlp (HuSpaCy and hunspell).
 * Mock: deterministic, used outside production when NLP_BASE_URL is unset.
 */
export interface Token {
  text: string;
  lemma: string;
  /** Universal Dependencies part of speech */
  pos: string;
  /** morphology, e.g. { Case: 'Ine', Number: 'Plur' } */
  feats: Record<string, string>;
  start: number;
  end: number;
  alpha: boolean;
}

export interface Sentence {
  text: string;
  start: number;
  end: number;
  tokens: Token[];
}

export interface Analysis {
  sentences: Sentence[];
}

function baseUrl(): string | undefined {
  const url = process.env.NLP_BASE_URL; // e.g. http://nyolc-nlp:8001
  if (!url && process.env.NODE_ENV === 'production') throw new Error('NLP_BASE_URL is not configured');
  return url;
}

async function post<T>(base: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    signal: AbortSignal.timeout(20_000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`nlp HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

/** Offsets are JavaScript string indexes, so `text.slice(start, end)` is the token. */
export async function analyze(text: string): Promise<Analysis> {
  const base = baseUrl();
  if (!base) return mockAnalysis(text);
  const data = await post<Analysis>(base, '/analyze', { text });
  // The service counts code points; JavaScript counts an emoji as two.
  const units = [0];
  for (const char of text) units.push(units[units.length - 1] + char.length);
  for (const sentence of data.sentences) {
    for (const span of [sentence, ...sentence.tokens]) {
      span.start = units[span.start];
      span.end = units[span.end];
    }
  }
  return data;
}

export async function spell(words: string[]): Promise<{ unknown: string[] }> {
  const base = baseUrl();
  if (!base) return { unknown: [] };
  return post(base, '/spell', { words });
}

function mockAnalysis(text: string): Analysis {
  const tokens: Token[] = [...text.matchAll(/\S+/g)].map((m) => ({
    text: m[0],
    lemma: m[0].toLowerCase(),
    pos: 'X',
    feats: {},
    start: m.index,
    end: m.index + m[0].length,
    alpha: /^\p{L}+$/u.test(m[0])
  }));
  if (!tokens.length) return { sentences: [] };
  const start = tokens[0].start;
  const end = tokens[tokens.length - 1].end;
  return { sentences: [{ text: text.slice(start, end), start, end, tokens }] };
}
