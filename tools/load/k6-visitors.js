// Source scripts/dev-env.sh and start scripts/test-stack.sh up first.
// k6 run --no-usage-report tools/load/k6-visitors.js
// Add -e STEPPED=1 for the capacity run. Never send test identities to another server.
import http from 'k6/http';
import { check, fail, sleep } from 'k6';

const base = __ENV.ORIGIN;
if (!/^http:\/\/localhost:\d+$/.test(base) || base !== 'http://localhost:' + __ENV.LH_PORT) {
  throw new Error('Use this worktree’s local test stack (source scripts/dev-env.sh)');
}

export const options = {
  maxRedirects: 0,
  thresholds: { checks: ['rate==1'], http_req_failed: ['rate==0'] },
  scenarios: {
    visitors: __ENV.STEPPED === '1'
      ? { executor: 'ramping-vus', startVUs: 10, stages: [10, 25, 50, 100, 150, 200].flatMap(target => [
          { target, duration: '15s' }, { target, duration: '1m' }
        ]) }
      : { executor: 'per-vu-iterations', vus: 10, iterations: 1 }
  }
};

const email = 'load-' + crypto.randomUUID() + '@example.com';

export default function () {
  const learner = __VU % 2 === 0;
  const headers = learner ? { 'X-Forwarded-User': email } : {};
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
  if (learner) {
    // The fixture's first exercise makes this production card due on a wrong answer.
    visit('/api/attempts', { exerciseId: 'a1-smoke-test-ex1', result: 'wrong' });
    visit('/api/attempts', { exerciseId: 'a1-smoke-test-ex2', result: 'correct' });
    const review = visit('/review');
    if (!check(review, { 'due card': r => r.body.includes('vocab:szia') })) fail('No review card');
    sleep(1);
    visit('/api/review', { srsItemId: 'vocab:szia', direction: 'production', result: 'correct' });
  } else {
    for (const form of ['ház', 'házakban']) visit('/api/word?form=' + encodeURIComponent(form));
    const story = visit('/read/story-reader-test');
    const clip = story.body.match(/\/audio\/[fmn]\/[a-f0-9]+\.mp3/);
    if (!clip) {
      check(story, { 'story has audio': () => false });
      fail('No story clip');
    }
    check(visit(clip[0]), { 'story audio': r => r.headers['Content-Type'] === 'audio/mpeg' });
  }
  sleep(1);
}
