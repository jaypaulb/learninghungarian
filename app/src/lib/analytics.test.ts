import { describe, it, expect, vi, afterEach } from 'vitest';

const env: Record<string, string> = {};
vi.mock('$app/env/public', () => ({
  get PUBLIC_UMAMI_URL() { return env.PUBLIC_UMAMI_URL; },
  get PUBLIC_UMAMI_SITE_ID() { return env.PUBLIC_UMAMI_SITE_ID; }
}));
const { track, lessonCounter, EVENTS } = await import('./analytics');

function browser(doNotTrack: string | null = null) {
  const sent = vi.fn();
  vi.stubGlobal('window', { umami: { track: sent } });
  vi.stubGlobal('navigator', { doNotTrack });
  return sent;
}
const configure = () =>
  Object.assign(env, { PUBLIC_UMAMI_URL: 'http://stats.invalid', PUBLIC_UMAMI_SITE_ID: 'site' });

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of Object.keys(env)) delete env[key];
});

describe('track', () => {
  it('strips properties that could identify a person or carry an answer', () => {
    configure();
    const sent = browser();
    track(EVENTS.lessonStart, { lesson: 'a1', email: 'a@example.com', userId: '1', USER_name: 'x', answerText: 'szia' });
    expect(sent).toHaveBeenCalledWith('lesson_start', { lesson: 'a1' });
  });

  it('does nothing without both variables', () => {
    env.PUBLIC_UMAMI_URL = 'http://stats.invalid';
    const sent = browser();
    track(EVENTS.signup);
    expect(sent).not.toHaveBeenCalled();
  });

  it('does nothing when Do Not Track is on', () => {
    configure();
    const sent = browser('1');
    track(EVENTS.signup);
    expect(sent).not.toHaveBeenCalled();
  });
});

describe('lessonCounter', () => {
  it('sends one start and one completion, however often an exercise is retried', () => {
    configure();
    const sent = browser();
    const count = lessonCounter('a1', 2);
    for (const id of ['ex1', 'ex1', 'ex2', 'ex2']) count(id);
    expect(sent.mock.calls.map(([name]) => name)).toEqual(['lesson_start', 'lesson_complete']);
  });
});
