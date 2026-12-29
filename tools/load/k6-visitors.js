// Source scripts/dev-env.sh and start scripts/test-stack.sh up first.
// k6 run --no-usage-report tools/load/k6-visitors.js
// Add -e STEPPED=1 for the capacity run. Never send test identities to another server.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';

const base = __ENV.ORIGIN;
if (!/^http:\/\/localhost:\d+$/.test(base) || base !== 'http://localhost:' + __ENV.LH_PORT) {
  throw new Error('Use this worktree’s local test stack (source scripts/dev-env.sh)');
}

const steps = [10, 25, 50, 100, 150, 200];
export const options = {
  maxRedirects: 0,
  thresholds: { checks: ['rate==1'], http_req_failed: ['rate==0'] },
  scenarios: __ENV.STEPPED === '1'
    ? Object.fromEntries(steps.map((vus, i) => [`users_${vus}`, {
        executor: 'constant-vus', vus, duration: '30s', startTime: `${i * 50}s`, gracefulStop: '20s'
      }]))
    : { smoke: { executor: 'per-vu-iterations', vus: 10, iterations: 1 } }
};

export default function () {
  const learner = __VU % 2 === 0;
  // Each journey needs a fresh due card. Repeating the same wrong answer eventually suspends it.
  const headers = learner ? { 'X-Forwarded-User': 'load-' + crypto.randomUUID() + '@example.com' } : {};
  function visit(path, data) {
    const response = data
      ? http.post(base + path, JSON.stringify({ ...data, eventId: crypto.randomUUID(), occurredAt: new Date().toISOString() }),
          { headers: { ...headers, Origin: base, 'Content-Type': 'application/json' } })
      : http.get(base + path, { headers });
    if (!check(response, { [path]: r => r.status === 200 && (!data || r.json('ok') === true) })) fail(path + ' HTTP ' + response.status);
    return response;
  }

  visit('/');
  sleep(1);
  visit('/learn');
  visit('/learn/a1-smoke-test');
  sleep(1);
  visit('/exams');
  visit('/exams/about/ecl');
  visit('/exams/cultural-knowledge/symbols');
  visit('/exams/cultural-knowledge/symbols/quiz');
  sleep(1);
  if (learner) {
    visit('/exams/sample-how-it-works/run');
    const accountId = visit('/api/progress/merge').json('accountId');
    visit('/api/attempts', { ref: 'cultural:symbols-01', accountId, result: 'correct' });
    // The fixture's first exercise makes this production card due on a wrong answer.
    visit('/api/attempts', { exerciseId: 'a1-smoke-test-ex1', result: 'wrong' });
    visit('/api/attempts', { exerciseId: 'a1-smoke-test-ex2', result: 'correct' });
    const review = visit('/review');
    if (!check(review, { 'due card': r => r.body.includes('vocab:szia') })) fail('No review card');
    sleep(1);
    visit('/api/review', { srsItemId: 'vocab:szia', direction: 'production', result: 'correct' });
  } else {
    visit('/grammar');
    visit('/grammar/inessive');
    visit('/dictionary?q=house');
    visit('/dictionary/' + encodeURIComponent('ház'));
    for (const form of ['ház', 'házakban']) visit('/api/word?form=' + encodeURIComponent(form));
    const story = visit('/read/story-reader-test');
    const clip = story.body.match(/\/audio\/[fmn]\/[a-f0-9]+\.mp3\?v=[a-f0-9-]+/);
    if (!clip) {
      check(story, { 'story has audio': () => false });
      fail('No story clip');
    }
    check(visit(clip[0]), { 'story audio': r => r.headers['Content-Type'] === 'audio/mpeg' });
  }
  sleep(1);
}
