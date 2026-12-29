// A Today session in the browser. It lives in this tab's sessionStorage, and the pages of its steps
// carry its id in their address. What the learner answers and reads is saved by those pages, as always.

import { isSwitchedOff } from '#lib/features.ts';
import { around, type Translate } from '#lib/i18n.ts';

/** A lesson's by language: in English, and in each the learner has had meanwhile, null where it has none. */
type Titles = Record<string, string | null>;
/**
 * What StepName.svelte makes a step's name from. Never the name itself: the browser keeps the steps, and
 * the learner can choose another language before the session is over.
 */
export type StepName =
  | { kind: 'review'; reviews: number; /** There are more than these today. */ more: boolean }
  | { kind: 'lesson'; titles: Titles; /** It starts with the explanation. */ explanation: boolean; exercises: { n: number; first: number; last: number } }
  | { kind: 'story'; hu: string; en: string }
  | { kind: 'speaking'; titles: Titles }
  /** From before the languages, when a step was kept with its name in English. */
  | { kind: 'review' | 'lesson' | 'speaking'; name: string };
/** One step of the plan. */
export type Step = StepName & { href: string; minutes: number };
/** From and to, in milliseconds of the server's clock. */
export type Segment = [number, number];
export type Summary = { minutes: number; reviews: number; exercises: number; stories: number; words: number };
export type Session = {
  id: string;
  userId: string;
  /** The server's proof of when it started the session. Missing until a report has reached it. */
  start?: string;
  steps: Step[];
  /** The step the learner was at last. */
  at: number;
  /** What to add to this device's clock to get the server's. */
  offset: number;
  /** When the learner was at work. */
  segments: Segment[];
  /** Set when the learner finishes: `segments` stays as it is, however often it has to be sent. */
  ended?: boolean;
  /** Set when it is over. */
  summary?: Summary;
};

/** The session lengths offered, in minutes. */
export const LENGTHS = [10, 20, 30];
export const MAX_SEGMENTS = 500;
const KEY = 'lh.session';
/** Without a tap, a key, a scroll or a sound for this long, the time since the last one is not counted. */
const IDLE_MS = 5 * 60_000;
/** After this long, a session that was left is not offered again. */
const STALE_MS = 12 * 3600_000;

/** Notes that the learner is at work now. `fresh` starts a new stretch, after a time away. */
export function extend(segments: Segment[], now: number, fresh: boolean): Segment[] {
  const last = segments.at(-1);
  if (last && !fresh && now >= last[1] && now - last[1] <= IDLE_MS) return [...segments.slice(0, -1), [last[0], now]];
  return [...segments, [now, now] as Segment].slice(-MAX_SEGMENTS);
}

/** The step's address within this session. */
export function stepHref({ id, steps }: Pick<Session, 'id' | 'steps'>, index: number): string {
  const url = new URL(steps[index]?.href ?? '/session', 'http://x');
  url.searchParams.set('session', id);
  return url.pathname + url.search + url.hash;
}

/** Which step has this page; -1 if none. No two steps have the same one. */
export const stepAt = ({ steps }: Session, pathname: string) => steps.findIndex((s) => pathOf(s) === pathname);
const pathOf = (step: Step) => new URL(step.href, 'http://x').pathname;

/** Without the steps in areas that have been switched off since the session began. */
function stillOn(session: Session): Session | null {
  const on = (s: Step) => !isSwitchedOff(pathOf(s));
  const steps = session.steps.filter(on);
  const at = Math.min(session.steps.slice(0, session.at).filter(on).length, steps.length - 1);
  return steps.length ? { ...session, steps, at } : null;
}

/** This learner's session in this tab, with the steps that can be opened now. Another learner's is thrown away. */
export function readSession(userId: string): Session | null {
  try {
    const session: Session | null = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (!session) return null;
    const last = session.segments.at(-1);
    if (session.userId === userId && last && Date.now() + session.offset - last[1] < STALE_MS) return stillOn(session);
    sessionStorage.removeItem(KEY);
  } catch {
    // storage is blocked, or holds something else
  }
  return null;
}

/** False if this browser keeps nothing. */
export function saveSession(session: Session): boolean {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
}

/** Sends all the stretches so far: the server adds only what is new to it. Null if it did not arrive. */
export async function report({ start, segments }: Pick<Session, 'start' | 'segments'>): Promise<{ now: number; start: string; summary: Summary } | null> {
  const res = await fetch('/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ start, segments }),
    keepalive: true // it is also sent while the page closes
  }).catch(() => null);
  return res?.ok ? res.json() : null;
}

/** Starts a session with these steps. Null if this browser cannot keep one. */
export async function startSession(userId: string, steps: Step[]): Promise<Session | null> {
  const sent = Date.now();
  const started = await report({ segments: [] });
  const offset = (started?.now ?? sent) - sent;
  const now = Date.now() + offset;
  const session: Session = { id: crypto.randomUUID(), userId, start: started?.start, steps, at: 0, offset, segments: [[now, now]] };
  return saveSession(session) ? session : null;
}

/** "exercises 6 to 10", or how many and from where if some in between are done. */
function range({ n, first, last }: { n: number; first: number; last: number }, t: Translate): string {
  if (n === 1) return t('exercise {n}', { n: first });
  if (last - first === n - 1) return t('exercises {first} to {last}', { first, last });
  return t('{n} exercises, from number {first}', { n, first });
}

/** The name of a step in the language of `t`, in pieces: a title is marked with the language it is in, `lang`. */
export function stepName(step: StepName, t: Translate): { text: string; lang?: string }[] {
  // First: one from before the languages has a `name` too, `Story:`.
  if (step.kind === 'story') return [{ text: `${t('Story:')} ` }, { text: step.hu, lang: 'hu' }, { text: ' (' }, { text: step.en, lang: t.of() }, { text: ')' }];
  if ('name' in step) return [{ text: step.name, lang: t.of() }];
  if (step.kind === 'review') {
    const reviews = step.reviews === 1 ? t('1 review') : t('{n} reviews', { n: step.reviews });
    return [{ text: step.more ? t('{reviews} in this session', { reviews }) : reviews }];
  }
  const [before, after] =
    step.kind === 'speaking'
      ? around(t, /* i18n */ 'Speaking: a phrase from {title}', 'title')
      : around(t, step.explanation ? /* i18n */ 'Lesson: {title}, the explanation and {exercises}' : /* i18n */ 'Lesson: {title}, {exercises}', 'title', { exercises: range(step.exercises, t) });
  const translated = step.titles[t.lang];
  return [{ text: before }, { text: translated ?? step.titles.en!, lang: t.own && (translated ? t.lang : 'en') }, { text: after }];
}

/** The session's steps with the titles of its lessons in `lang` too, if another language was chosen since it began. Kept in the browser as well. */
export async function retitle({ id, userId, steps }: Session, lang: string): Promise<Step[]> {
  const lacks = (s: Step): s is Step & { titles: Titles } => 'titles' in s && !Object.hasOwn(s.titles, lang);
  const lesson = (s: Step) => pathOf(s).slice('/learn/'.length);
  const wanted = steps.filter(lacks).map(lesson);
  if (!wanted.length) return steps;
  const res = await fetch(`/api/session/titles?${new URLSearchParams([['lang', lang], ...wanted.map((id) => ['lesson', id])])}`).catch(() => null);
  if (!res?.ok) return steps; // they stay in English
  const titles: Titles = await res.json();
  const titled = steps.map((s) => (lacks(s) ? { ...s, titles: { ...s.titles, [lang]: titles[lesson(s)] ?? null } } : s));
  const kept = readSession(userId); // it may have moved on since
  if (kept?.id === id) saveSession({ ...kept, steps: titled });
  return titled;
}

export const about = (minutes: number, t: Translate) => t('about {n} min', { n: Math.max(1, Math.round(minutes)) });
