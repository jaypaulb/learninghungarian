/**
 * Client for the pronunciation service in services/pron: was one sound of a recording said as another?
 * PRON_BASE_URL is the switch. Unset: off. An address: that service. `mock`, outside production: every
 * word was said as its partner, and a sentence gets no remark.
 * The service only ever adds a hint, so its failure is never the learner's: every call then answers "no remark".
 */
import { z } from 'zod';

export type Judged = Record<string, string[]>;
export type SentenceRemark = { word: string; sound: string; heard: string };

const HEALTH_MS = 500; // a page may be waiting for it
const WORD_MS = 5_000;
const SENTENCE_MS = 10_000; // nothing waits for it
const REMEMBER_MS = 60_000;

const MOST_BYTES = 10_000; // of an answer; real ones have a few hundred

const sound = z.string().regex(/^\p{Ll}{1,3}$/u);
const contrast = z.string().regex(/^\p{Ll}{1,3}(\/\p{Ll}{1,3})?$/u); // e/é, or gy alone
/** What the service answers: the sounds, and for people the contrasts, in single words and in sentences. */
const healthShape = z.object({ judged: z.record(sound, z.array(sound)), words: z.array(contrast), sentences: z.array(contrast) });
const wordShape = z.object({ other: z.boolean() });
const sentenceShape = z.object({ remark: z.object({ word: z.string(), sound, heard: sound }).nullable() });
type Health = z.infer<typeof healthShape>;
const NOTHING: Health = { judged: {}, words: [], sentences: [] };
const MOCK: Health = { judged: { e: ['é'], é: ['e'], s: ['sz'], sz: ['s'] }, words: ['e/é', 's/sz'], sentences: ['e/é'] };

function baseUrl(): string | undefined {
  const url = process.env.PRON_BASE_URL; // e.g. http://nyolc-pron:8002
  return url === 'mock' && process.env.NODE_ENV === 'production' ? undefined : url || undefined;
}

export const pronunciationOn = () => baseUrl() !== undefined;

/** The answer, or an error for anything that is not one. */
async function call<T>(shape: z.ZodType<T>, path: string, ms: number, body?: Blob): Promise<T> {
  const res = await fetch(`${baseUrl()}${path}`, { method: body ? 'POST' : 'GET', body, redirect: 'error', signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > MOST_BYTES) throw new RangeError(); // leaving the loop closes the connection
    parts.push(part);
  }
  return shape.parse(JSON.parse(Buffer.concat(parts).toString()));
}

/** The words go in the body, on a line before the recording: an address ends up in logs. */
const withWords = (words: Record<string, string>, wav: Blob) => new Blob([JSON.stringify(words), '\n', wav]);

/** Neither the words nor the service's answer belong in the log. */
const failed = (e: unknown) => console.error('pronunciation service:', e instanceof Error && /^HTTP \d+$/.test(e.message) ? e.message : (e as Error).name);

let known: { from: string; until: number; health: Promise<Health> } | undefined;

/** Which contrasts get a hint. A setting of the service, so it is asked. All empty when the service is off or away. */
export function contrasts(): Promise<Health> {
  const base = baseUrl();
  if (!base) return Promise.resolve(NOTHING);
  if (base === 'mock') return Promise.resolve(MOCK);
  if (known?.from !== base || known.until < Date.now()) {
    const health = call(healthShape, '/health', HEALTH_MS).catch((e) => (failed(e), NOTHING));
    known = { from: base, until: Date.now() + REMEMBER_MS, health };
  }
  return known.health;
}

/** Each sound that is judged in single words, with those it can be mistaken for. */
export const judged = async (): Promise<Judged> => (await contrasts()).judged;

/** Whether `other` was said where `expected` should have been. The two words differ in one sound. */
export async function saidOther(wav: Blob, expected: string, other: string): Promise<boolean> {
  if (baseUrl() === 'mock') return true;
  return call(wordShape, '/word', WORD_MS, withWords({ expected, other }, wav)).then((r) => r.other, (e) => (failed(e), false));
}

/** Whether a remark is about a word of this text, and a contrast that is judged. */
const fits = ({ word, sound, heard }: SentenceRemark, text: string, sentences: string[]) =>
  text.normalize('NFC').toLowerCase().split(/[^\p{L}]+/u).includes(word) &&
  word.includes(sound) &&
  heard !== sound &&
  sentences.map((c) => c.split('/')).some((c) => c.includes(sound) && (c.length === 1 || c.includes(heard)));

/** The remark on the one sound that is judged in this sentence. */
export async function sentenceRemark(wav: Blob, text: string): Promise<SentenceRemark | null> {
  if (baseUrl() === 'mock') return null;
  const { sentences } = await contrasts();
  if (!sentences.length) return null;
  try {
    const { remark } = await call(sentenceShape, '/sentence', SENTENCE_MS, withWords({ text }, wav));
    if (remark && !fits(remark, text, sentences)) throw new RangeError();
    return remark;
  } catch (e) {
    failed(e);
    return null;
  }
}
