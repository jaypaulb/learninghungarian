// A Today session in the browser. It lives in this tab's sessionStorage, and the pages of its steps
// carry its id in their address. What the learner answers and reads is saved by those pages, as always.

import { isSwitchedOff } from '$lib/features';
import type { Translate } from '$lib/i18n';

/** One step of the plan. `hu` and `en`: a Hungarian title after the name, and its meaning. */
export type Step = { kind: 'review' | 'lesson' | 'story' | 'speaking'; name: string; hu?: string; en?: string; href: string; minutes: number };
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

export const about = (minutes: number, t: Translate) => t('about {n} min', { n: Math.max(1, Math.round(minutes)) });
