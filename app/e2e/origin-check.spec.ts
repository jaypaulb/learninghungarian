import { spawn, type ChildProcess } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { test, expect } from './helpers/test';
import { ADMIN_EMAIL } from './helpers/admin';

// Requests here are made with Node's fetch, which adds no Origin and no content type of its own.

const FOREIGN = 'https://other.example.com';
const PASSWORD = 'correct horse battery';
const APP = fileURLToPath(new URL('..', import.meta.url));

let base: string;
test.beforeAll(({}, testInfo) => void (base = testInfo.project.use.baseURL!));

type Body = FormData | URLSearchParams | object;
type Send = { path: string; headers?: Record<string, string>; body: Body };
type Case = Send & {
  /** Everything the request could change, read from outside. */
  state: () => Promise<unknown>;
  /** The status of the normal request. */
  ok: number;
};

async function post({ path, headers, body }: Send, origin: string | null, withType = true, site = base) {
  const isForm = body instanceof FormData || body instanceof URLSearchParams;
  const encoded = new Response(isForm ? body : JSON.stringify(body));
  const type = isForm ? encoded.headers.get('content-type')! : 'application/json';
  return fetch(site + path, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      Accept: isForm ? 'text/html' : '*/*',
      ...headers,
      ...(origin !== null && { Origin: origin }),
      ...(withType && { 'Content-Type': type })
    },
    body: new Uint8Array(await encoded.arrayBuffer()) // bytes, so that fetch adds no content type
  });
}

const newEmail = () => `e2e-origin-${crypto.randomUUID()}@example.com`;
const as = (email: string) => ({ 'X-Forwarded-User': email });
const form = (fields: Record<string, string>) => new URLSearchParams(fields);
const exported = async (headers: Record<string, string>, site = base) => {
  const data = await (await fetch(`${site}/account/export`, { headers })).json();
  delete data.exportedAt; // differs on every read
  return data;
};
const own = async (send: Send) => expect((await post(send, base)).status).toBeLessThan(400);
const signIn = (email: string) => ({ path: '/login', body: form({ email, password: PASSWORD }) });
const cookieOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith('session='))!.split(';')[0];

/** Signs up, and returns the session cookie. */
async function signUp(email: string, site = base, origin = site) {
  const res = await post({ path: '/signup', body: form({ email, password: PASSWORD }) }, origin, true, site);
  expect(res.status).toBe(303);
  return cookieOf(res);
}

/** A case for a signed-in learner, whose exported data must not change. */
async function learner(path: string, body: Body, ok = 200): Promise<Case> {
  const headers = as(newEmail());
  await exported(headers); // creates the account
  return { path, headers, body, ok, state: () => exported(headers) };
}

async function resetRequest(action: string): Promise<Case> {
  const email = newEmail();
  await own({ path: '/forgot', body: form({ email }) });
  const html = await (await fetch(`${base}/admin/resets`, { headers: as(ADMIN_EMAIL) })).text();
  const id = html.slice(html.indexOf(email)).match(/name="id" value="([^"]+)"/)![1];
  return {
    path: `/admin/resets?/${action}`,
    headers: as(ADMIN_EMAIL),
    body: form({ id }),
    ok: 200,
    state: async () => (await exported(as(email))).resetRequests
  };
}

const EXAM = '/exams/sample-how-it-works/run';

/** An exam that is being sat: in its first section, or with that one handed in and `begun` or not the next. */
async function exam(section: 'questions' | 'listening', begun = true) {
  const c = await learner(`${EXAM}?/start`, form({}), 303);
  await own(c);
  const attemptId: string = (await exported(c.headers!)).examAttempts[0].id;
  const finish = { ...c, path: `${EXAM}?/finish`, body: form({ attemptId, sectionId: 'questions', answers: '{}', revisions: '{}' }) };
  const begin = { ...c, path: `${EXAM}?/begin`, body: form({ sectionId: 'listening' }) };
  if (section === 'listening') await own(finish);
  if (section === 'listening' && begun) await own(begin);
  return { attemptId, finish, begin, json: (path: string, body: Body): Case => ({ ...c, path: EXAM + path, body, ok: 200 }) };
}

const answer = { exerciseId: 'a1-smoke-test-ex1', result: 'wrong' };

/** Every action and endpoint that takes a POST: [route, name, what a normal request looks like]. */
const CASES: [route: string, name: string, make: () => Promise<Case>][] = [
  ['/api/attempts', '/api/attempts', () => learner('/api/attempts', answer)],
  [
    '/api/review',
    '/api/review',
    async () => {
      const c = await learner('/api/review', { srsItemId: '', result: 'correct' });
      await own({ ...c, path: '/api/attempts', body: answer });
      const { srsItemId, skill, modality, direction } = (await exported(c.headers!)).srs[0];
      return { ...c, body: { srsItemId, skill, modality, direction, result: 'correct' } };
    }
  ],
  [
    '/api/speech',
    '/api/speech',
    () => {
      const body = new FormData();
      body.append('audio', new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }), 'speech.webm');
      body.append('exerciseId', 'a1-alphabet-ex10');
      return learner('/api/speech', body);
    }
  ],
  ['/api/tutor', '/api/tutor', () => learner('/api/tutor', { history: [{ role: 'user', content: 'Hello' }] })],
  ['/api/feedback', '/api/feedback', () => learner('/api/feedback', { message: 'Origin check test.' })],
  [
    '/api/progress/merge',
    '/api/progress/merge',
    () =>
      learner('/api/progress/merge', {
        events: [{ ...answer, eventId: crypto.randomUUID(), occurredAt: new Date().toISOString() }]
      })
  ],
  [
    '/signup',
    '/signup',
    async () => {
      const email = newEmail();
      return { ...signIn(email), path: '/signup', ok: 303, state: async () => (await post(signIn(email), base)).status };
    }
  ],
  [
    '/login',
    '/login',
    async () => {
      const email = newEmail();
      await signUp(email);
      return { ...signIn(email), ok: 303, state: async () => null }; // the session cookie is checked for every case
    }
  ],
  [
    '/logout',
    '/logout',
    async () => {
      const headers = { Cookie: await signUp(newEmail()) };
      return { path: '/logout', headers, body: form({}), ok: 303, state: () => exported(headers).catch(() => 'signed out') };
    }
  ],
  [
    '/forgot',
    '/forgot',
    async () => {
      const email = newEmail();
      const state = async () => (await exported(as(email))).resetRequests;
      return { path: '/forgot', body: form({ email }), ok: 200, state };
    }
  ],
  ['/account', '/account?/delete', () => learner('/account?/delete', form({}), 303)],
  [
    '/admin/feedback',
    '/admin/feedback?/resolve',
    async () => {
      const sender = await learner('/api/feedback', { message: 'Origin check test, for the admin.' });
      await own(sender);
      const { id } = (await exported(sender.headers!)).feedback[0];
      const body = form({ id, decision: 'rejected', note: '' });
      return { path: '/admin/feedback?/resolve', headers: as(ADMIN_EMAIL), body, ok: 303, state: sender.state };
    }
  ],
  ['/exams/[examId]/run', '/exams/[examId]/run?/start', () => learner(`${EXAM}?/start`, form({}), 303)],
  ['/exams/[examId]/run', '/exams/[examId]/run?/finish', async () => (await exam('questions')).finish],
  ['/exams/[examId]/run', '/exams/[examId]/run?/begin', async () => (await exam('listening', false)).begin],
  [
    '/exams/[examId]/run/answer',
    '/exams/[examId]/run/answer',
    async () => {
      const { attemptId, json } = await exam('questions');
      return json('/answer', { attemptId, sectionId: 'questions', answers: { shop: 0 }, revisions: { shop: 1 } });
    }
  ],
  [
    '/exams/[examId]/run/play',
    '/exams/[examId]/run/play',
    async () => {
      const { attemptId, json } = await exam('listening');
      return json('/play', { attemptId, sectionId: 'listening', part: 0, voice: 'f' });
    }
  ],
  ['/admin/resets', '/admin/resets?/reset', () => resetRequest('reset')],
  ['/admin/resets', '/admin/resets?/dismiss', () => resetRequest('dismiss')]
];

for (const [, name, make] of CASES) {
  test(`${name} refuses a cross-site request, changes nothing, and takes a normal one`, async () => {
    const c = await make();
    const before = await c.state();
    for (const [what, origin, withType, status] of [
      ['foreign origin', FOREIGN, true, 403],
      ['opaque origin', 'null', true, 403],
      ['no origin', null, true, 403],
      ['foreign origin, no content type', FOREIGN, false, 403],
      ['no origin, no content type', null, false, 403],
      ['own origin, no content type', base, false, 415]
    ] as const) {
      const res = await post(c, origin, withType);
      expect(res.status, what).toBe(status);
      expect(res.headers.getSetCookie(), what).toEqual([]);
    }
    expect(await c.state()).toEqual(before);

    const res = await post(c, base);
    expect(res.status).toBe(c.ok);
    if (name === '/login') expect(cookieOf(res)).toBeTruthy();
    else expect(await c.state()).not.toEqual(before);
  });
}

test('every route that changes something is covered above', () => {
  const routes = `${APP}src/routes`;
  const found = readdirSync(routes, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\+(page\.)?server\.[jt]s$/.test(file))
    .filter((file) =>
      /export\s+(const|let|(async\s+)?function)\s+(POST|PUT|PATCH|DELETE|fallback|actions)\b/.test(readFileSync(`${routes}/${file}`, 'utf8'))
    )
    .map((file) => `/${file.replace(/\/\+(page\.)?server\.[jt]s$/, '')}`);
  expect([...new Set(CASES.map(([route]) => route))].sort()).toEqual(found.sort());
});

test('the delete-account form works', async ({ page }) => {
  const email = newEmail();
  await page.goto('/signup');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.waitForURL('**/learn');
  await page.goto('/account');
  await page.getByRole('button', { name: 'Delete my account' }).click(); // the form is only shown by a script
  await page.getByRole('button', { name: 'Really delete' }).click();
  await page.waitForURL(`${base}/`);
  expect((await post(signIn(email), base)).status).toBe(400); // the account is gone
});

test.describe('without scripts on the page', () => {
  test.use({ javaScriptEnabled: false });

  test('sign-up, sign-out, sign-in and forgot-password work', async ({ page }) => {
    const email = newEmail();
    const go = (path: string) => page.goto(path, { waitUntil: 'load' }); // there is no hydration to wait for
    const fill = async (button: string) => {
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password').fill(PASSWORD);
      await page.getByRole('button', { name: button }).click();
      await page.waitForURL('**/learn');
    };
    await go('/signup');
    await fill('Create an account');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL(`${base}/`);
    await go('/login');
    await fill('Sign in');
    await go('/forgot');
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Ask for a new password' }).click();
    await expect(page.getByTestId('forgot-sent')).toBeVisible();
  });

  test.describe('admin', () => {
    test.use({ extraHTTPHeaders: { 'X-Forwarded-User': ADMIN_EMAIL } });

    test('the admin forms work', async ({ page }) => {
      const email = newEmail();
      const message = `Origin check, no scripts ${email}`;
      await own({ path: '/forgot', body: form({ email }) });
      await own({ path: '/api/feedback', headers: as(email), body: { message } });

      await page.goto('/admin/resets', { waitUntil: 'load' });
      await page.getByTestId('reset-row').filter({ hasText: email }).getByRole('button', { name: 'Dismiss' }).click();
      await expect(page.getByTestId('reset-row').filter({ hasText: email })).toContainText('handled');

      await page.goto('/admin/feedback', { waitUntil: 'load' });
      const row = page.getByTestId('feedback-row').filter({ hasText: message });
      // By keyboard: with scripts off, Playwright's wait before a click can stall on this page.
      await row.getByRole('button', { name: 'Accept' }).press('Enter');
      await expect(row).toContainText('accepted');
    });
  });
});

test.describe('production mode, behind a proxy', () => {
  const SITE = 'https://magyarul.example.com';
  let app: ChildProcess;
  let direct: string;

  // The same build as production, whose public address (ORIGIN) is not the address it listens on.
  test.beforeAll(async () => {
    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, '127.0.0.1', () => {
        const { port } = probe.address() as AddressInfo;
        probe.close(() => resolve(port));
      });
    });
    direct = `http://localhost:${port}`;
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), ORIGIN: SITE };
    for (const name of ['DEV_USER_EMAIL', 'ADMIN_EMAILS', 'SMTP_PASS', 'PUBLIC_UMAMI_URL', 'PUBLIC_UMAMI_SITE_ID']) delete env[name];
    app = spawn(process.execPath, ['build'], { cwd: APP, env, stdio: ['ignore', 'ignore', 'inherit'] });
    await expect.poll(() => fetch(`${direct}/health`).then((r) => r.status, () => 0), { timeout: 20_000 }).toBe(200);
  });
  test.afterAll(() => void app?.kill());

  test('only ORIGIN counts, never the Host or a forwarded header', async () => {
    const Cookie = await signUp(newEmail(), direct, SITE);
    const data = () => exported({ Cookie }, direct);
    const before = await data();
    const send = (origin: string, headers = {}) =>
      post({ path: '/api/attempts', headers: { Cookie, ...headers }, body: answer }, origin, true, direct);

    expect((await send(direct)).status).toBe(403); // agrees with the Host header
    const forwarded = { 'X-Forwarded-Host': 'other.example.com', 'X-Forwarded-Proto': 'https', Forwarded: 'host=other.example.com;proto=https' };
    expect((await send(FOREIGN, forwarded)).status).toBe(403);
    expect(await data()).toEqual(before);

    expect((await send(SITE, forwarded)).status).toBe(200);
    expect((await data()).attemptLog).toHaveLength(1);
  });
});
