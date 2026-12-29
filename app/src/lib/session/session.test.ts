import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { english, translator } from '$lib/i18n';
import { extend, readSession, saveSession, stepAt, stepHref, stepName, type Segment, type Session, type StepName } from './session';

const off = vi.hoisted(() => ({ area: '' }));
vi.mock('$lib/features', () => ({ isSwitchedOff: (path: string) => !!off.area && path.startsWith(off.area) }));

const MIN = 60_000;

describe('extend', () => {
  it('counts the time between two signs of work, and starts again after a time away or a long silence', () => {
    let s: Segment[] = extend([], 0, true);
    s = extend(s, 4 * MIN, false);
    expect(s).toEqual([[0, 4 * MIN]]);
    s = extend(s, 6 * MIN, true); // the tab was hidden
    s = extend(s, 7 * MIN, false);
    s = extend(s, 13 * MIN, false); // six minutes without a sign
    expect(s).toEqual([[0, 4 * MIN], [6 * MIN, 7 * MIN], [13 * MIN, 13 * MIN]]);
  });

  it('does not go back when the clock does', () => {
    expect(extend([[5 * MIN, 9 * MIN]], 8 * MIN, false)).toEqual([[5 * MIN, 9 * MIN], [8 * MIN, 8 * MIN]]);
  });
});

const steps = ['/review?limit=3', '/learn/a?from=next', '/learn/b#b-ex9'].map((href) => ({ kind: 'story' as const, hu: 'x', en: 'y', href, minutes: 1 }));
const session: Session = { id: 'ID', userId: 'me', steps, at: 1, offset: 0, segments: [[0, Date.now()]] };

it('puts the session in the address of each step, and the summary after the last', () => {
  expect([0, 1, 2, 3].map((i) => stepHref(session, i))).toEqual([
    '/review?limit=3&session=ID',
    '/learn/a?from=next&session=ID',
    '/learn/b?session=ID#b-ex9',
    '/session?session=ID'
  ]);
  expect(['/review', '/learn/b', '/learn/c'].map((p) => stepAt(session, p))).toEqual([0, 2, -1]);
});

describe('the name of a step', () => {
  const t = translator('xx', { 'Lesson: {title}, {exercises}': 'L {exercises} {title}', 'exercise {n}': 'E{n}', '{n} reviews': 'R{n}', 'Story:': 'S:' });
  const name = (step: StepName, by = english) => stepName(step, by).map((p) => p.text).join('');
  const lesson = { kind: 'lesson' as const, titles: { en: 'One', xx: 'Eins' }, explanation: false, exercises: { n: 1, first: 4, last: 4 } };

  it('is made when it is shown, so that it follows the language', () => {
    const kept = JSON.parse(JSON.stringify(lesson)); // as from sessionStorage
    expect([name(kept), name(kept, t)]).toEqual(['Lesson: One, exercise 4', 'L E4 Eins']);
    expect(stepName(kept, t)[1]).toEqual({ text: 'Eins', lang: 'xx' });
    expect(stepName({ ...kept, titles: { en: 'One' } }, t)[1]).toEqual({ text: 'One', lang: 'en' });
  });

  it('says how much there is', () => {
    const exercises = (n: number, first: number, last: number, explanation = false) => name({ ...lesson, explanation, exercises: { n, first, last } });
    expect([exercises(5, 1, 5, true), exercises(3, 6, 8), exercises(4, 6, 10)]).toEqual([
      'Lesson: One, the explanation and exercises 1 to 5', 'Lesson: One, exercises 6 to 8', 'Lesson: One, 4 exercises, from number 6'
    ]);
    expect([name({ kind: 'review', reviews: 1, more: false }), name({ kind: 'review', reviews: 16, more: true })]).toEqual(['1 review', '16 reviews in this session']);
    expect([name({ kind: 'speaking', titles: { en: 'One' } }), name({ kind: 'story', hu: 'T', en: 'E' })]).toEqual(['Speaking: a phrase from One', 'Story: T (E)']);
    expect(stepName({ kind: 'story', hu: 'T', en: 'E' }, t).map((p) => p.lang)).toEqual([undefined, 'hu', undefined, 'en', undefined]);
  });
});

describe('what the tab keeps', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k)
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is only for the learner who began it, and not for ever', () => {
    saveSession(session);
    expect(readSession('me')).toEqual(session);
    expect(readSession('someone else')).toBeNull();
    expect(readSession('me')).toBeNull(); // thrown away
    saveSession({ ...session, segments: [[0, Date.now() - 13 * 60 * MIN]] });
    expect(readSession('me')).toBeNull();
  });

  it('leaves out the steps in an area that is switched off now', () => {
    const story = { ...steps[0], href: '/read/x' };
    const paths = () => readSession('me')?.steps.map((s) => s.href);
    off.area = '/read';
    saveSession({ ...session, steps: [steps[0], story, steps[1]], at: 1 }); // left at the story
    expect(paths()).toEqual([steps[0].href, steps[1].href]);
    expect(readSession('me')?.at).toBe(1); // what came after it
    saveSession({ ...session, steps: [steps[0], story], at: 1 });
    expect(readSession('me')?.at).toBe(0); // it was the last
    saveSession({ ...session, steps: [story], at: 0 });
    expect(readSession('me')).toBeNull();
    off.area = '';
  });

  it('may be nothing', () => {
    vi.stubGlobal('sessionStorage', undefined);
    expect(saveSession(session)).toBe(false);
    expect(readSession('me')).toBeNull();
  });
});
