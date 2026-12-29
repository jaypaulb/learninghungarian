/**
 * Client for the pronunciation service in services/pron: was one sound of a recording said as another?
 * PRON_BASE_URL is the switch. Unset: off. An address: that service. `mock`, outside production: every
 * word was said as its partner, and a sentence gets no remark.
 * The service only ever adds a hint, so its failure is never the learner's: every call then answers "no remark".
 */
export type Judged = Record<string, string[]>;
export type SentenceRemark = { word: string; sound: string; heard: string };

const HEALTH_MS = 500; // a page may be waiting for it
const WORD_MS = 5_000;
const SENTENCE_MS = 10_000; // nothing waits for it
const REMEMBER_MS = 60_000;

/** What the service answers: the sounds, and for people the contrasts, in single words and in sentences. */
type Health = { judged: Judged; words: string[]; sentences: string[] };
const NOTHING: Health = { judged: {}, words: [], sentences: [] };
const MOCK: Health = { judged: { e: ['é'], é: ['e'], s: ['sz'], sz: ['s'] }, words: ['e/é', 's/sz'], sentences: ['e/é', 's/sz'] };

function baseUrl(): string | undefined {
  const url = process.env.PRON_BASE_URL; // e.g. http://nyolc-pron:8002
  return url === 'mock' && process.env.NODE_ENV === 'production' ? undefined : url || undefined;
}

export const pronunciationOn = () => baseUrl() !== undefined;

async function call(path: string, ms: number, wav?: Blob) {
  const res = await fetch(`${baseUrl()}${path}`, { method: wav ? 'POST' : 'GET', body: wav, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Neither the words nor the service's answer belong in the log. */
const failed = (e: unknown) => console.error('pronunciation service:', e instanceof Error && /^HTTP \d+$/.test(e.message) ? e.message : (e as Error).name);

let known: { from: string; until: number; health: Promise<Health> } | undefined;

/** Which contrasts get a hint. A setting of the service, so it is asked. All empty when the service is off or away. */
export function contrasts(): Promise<Health> {
  const base = baseUrl();
  if (!base) return Promise.resolve(NOTHING);
  if (base === 'mock') return Promise.resolve(MOCK);
  if (known?.from !== base || known.until < Date.now()) {
    const health = call('/health', HEALTH_MS).catch((e) => (failed(e), NOTHING));
    known = { from: base, until: Date.now() + REMEMBER_MS, health };
  }
  return known.health;
}

/** Each sound that is judged in single words, with those it can be mistaken for. */
export const judged = async (): Promise<Judged> => (await contrasts()).judged;

/** Whether `other` was said where `expected` should have been. The two words differ in one sound. */
export async function saidOther(wav: Blob, expected: string, other: string): Promise<boolean> {
  if (baseUrl() === 'mock') return true;
  return call(`/word?${new URLSearchParams({ expected, other })}`, WORD_MS, wav).then((r) => r.other === true, (e) => (failed(e), false));
}

/** The remark on the one sound that is judged in this sentence. */
export async function sentenceRemark(wav: Blob, text: string): Promise<SentenceRemark | null> {
  if (baseUrl() === 'mock') return null;
  return call(`/sentence?${new URLSearchParams({ text })}`, SENTENCE_MS, wav).then((r) => r.remark ?? null, (e) => (failed(e), null));
}
