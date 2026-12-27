// Cookie-less visit counting with a self-hosted Umami. Off unless both PUBLIC_UMAMI_* variables
// are set and the browser does not ask not to be tracked. Everything here runs in the browser.
import { env } from '$env/dynamic/public';

export const EVENTS = {
  signup: 'signup',
  lessonStart: 'lesson_start',
  lessonComplete: 'lesson_complete',
  reviewSession: 'review_session',
  storyOpen: 'story_open',
  storyComplete: 'story_complete',
  drillSession: 'drill_session',
  tutorMessage: 'tutor_message',
  examStart: 'exam_start',
  examFinish: 'exam_finish'
} as const;

export type EventName = (typeof EVENTS)[keyof typeof EVENTS];
type Props = Record<string, string | number | boolean>;

declare global {
  interface Window {
    umami?: { track: (name: string, data?: Props) => void };
  }
}

const PRIVATE = /email|user|answer/i;
const SIGNUP_FLAG = 'signup-submitted';
// Events sent before the tracker has loaded (a page's onMount runs before the layout's).
const queue: [EventName, Props | undefined][] = [];

function config() {
  const url = env.PUBLIC_UMAMI_URL?.replace(/\/+$/, '');
  const siteId = env.PUBLIC_UMAMI_SITE_ID;
  if (typeof window === 'undefined' || !url || !siteId || navigator.doNotTrack === '1') return null;
  return { url, siteId };
}

export function track(name: EventName, props?: Props) {
  if (!config()) return;
  const data = props && Object.fromEntries(Object.entries(props).filter(([key]) => !PRIVATE.test(key)));
  if (window.umami) window.umami.track(name, data);
  else queue.push([name, data]);
}

/**
 * Counts one visit to a lesson, signed in or not: call it with each answered exercise. The lesson
 * starts with the first answer and is complete when every exercise has had one.
 */
export function lessonCounter(lesson: string, total: number) {
  const answered = new Set<string>();
  return (exerciseId: string) => {
    if (answered.has(exerciseId)) return;
    answered.add(exerciseId);
    if (answered.size === 1) track(EVENTS.lessonStart, { lesson });
    if (answered.size === total) track(EVENTS.lessonComplete, { lesson });
  };
}

/** Adds the Umami script tag. Call once, from the root layout. */
export function startAnalytics() {
  const c = config();
  if (!c) return;
  const script = document.createElement('script');
  script.defer = true;
  script.src = `${c.url}/script.js`;
  script.dataset.websiteId = c.siteId;
  script.dataset.excludeSearch = 'true';
  script.onload = () => queue.splice(0).forEach(([name, data]) => window.umami?.track(name, data));
  document.head.appendChild(script);
}

// Signing up is a plain form post that ends in a redirect, so the form leaves a note for the next
// page. A rejected sign-up lands on a signed-out page, which drops the note.
export function noteSignup() {
  if (config()) sessionStorage.setItem(SIGNUP_FLAG, '1');
}

export function reportSignup(signedIn: boolean) {
  if (!config() || !sessionStorage.getItem(SIGNUP_FLAG)) return;
  sessionStorage.removeItem(SIGNUP_FLAG);
  if (signedIn) track(EVENTS.signup);
}
