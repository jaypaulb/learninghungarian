import { cpSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { test, expect } from './helpers/test';
import { ADMIN_EMAIL } from './helpers/admin';
import { buildApp, copyApp, startApp } from './helpers/app';
import { WITH_LANGUAGES } from './helpers/languages';
import { STATE_CHANGING } from './helpers/state-changing';

// Requests here are made with Node's fetch, which adds no Origin and no content type of its own.

const FOREIGN = 'https://other.example.com';
const PASSWORD = 'correct horse battery';

let base: string;
test.beforeAll(({}, testInfo) => void (base = testInfo.project.use.baseURL!));

type Body = FormData | URLSearchParams | object;
type Send = { path: string; method?: 'POST' | 'PUT' | 'PATCH'; headers?: Record<string, string>; body: Body };
type Case = Send & {
  /** Everything the request could change, read from outside. */
  state: () => Promise<unknown>;
  /** The status of the normal request. */
  ok: number;
  /** What a normal request's answer shows, for one that changes nothing `state` can read. */
  answers?: (res: Response) => Promise<void>;
};

async function post({ path, method = 'POST', headers, body }: Send, origin: string | null, withType = true, site = base) {
  const isForm = body instanceof FormData || body instanceof URLSearchParams;
  const encoded = new Response(isForm ? body : JSON.stringify(body));
  const type = isForm ? encoded.headers.get('content-type')! : 'application/json';
  return fetch(site + path, {
    method,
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
const cookieOf = (res: Response, name = 'session') => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))!.split(';')[0];

const signUpForms = new Map<string, Promise<Record<string, string>>>();
/** The hidden fields of the sign-up form, once it is old enough: the app refuses one sent within two seconds. */
function signUpForm(site: string) {
  const made = async () => {
    const html = await (await fetch(`${site}/signup`)).text();
    await new Promise((resolve) => setTimeout(resolve, 2100));
    return { subject: '', shown_at: html.match(/name="shown_at" value="([^"]+)"/)![1] };
  };
  if (!signUpForms.has(site)) signUpForms.set(site, made());
  return signUpForms.get(site)!;
}

/** Signs up, and returns the session cookie. */
async function signUp(email: string, site = base, origin = site) {
  const res = await post({ path: '/signup', body: form({ email, password: PASSWORD, ...(await signUpForm(site)) }) }, origin, true, site);
  expect(res.status).toBe(303);
  return cookieOf(res);
}

/** A case for a signed-in learner, whose exported data must not change. */
async function learner(path: string, body: Body, ok = 200): Promise<Case> {
  const headers = as(newEmail());
  await exported(headers); // creates the account
  return { path, headers, body, ok, state: () => exported(headers) };
}

/** An account that signed up, with its cookies: `confirmed` ones may change passkeys and recovery codes. */
async function account() {
  const email = newEmail();
  const Cookie = await signUp(email);
  const res = await post({ path: '/account?/confirm', headers: { Cookie }, body: form({ password: PASSWORD }) }, base);
  const confirmed = { Cookie: `${Cookie}; ${cookieOf(res, 'confirmed')}` };
  const page = async () => (await fetch(`${base}/account`, { headers: { Cookie } })).text();
  const codesLeft = async () => (await page()).match(/You have (\d+) unused/)?.[1] ?? 'none';
  return { email, Cookie, confirmed, page, codesLeft };
}

/** The same with recovery codes, one of which can be used. */
async function withCode() {
  const a = await account();
  const res = await post({ path: '/account?/recoveryCodes', headers: a.confirmed, body: form({}) }, base);
  const code = (await res.text()).match(/<li>([2-9A-Z]{5}-[2-9A-Z]{5})/)![1];
  return { ...a, recovery: { path: '/login/recovery', body: form({ email: a.email, code }) } };
}

const nothing = async () => null;
const givesChallenge = async (res: Response) => expect((await res.json()).challenge).toBeTruthy();
/** An invented answer from an authenticator gets as far as the endpoint. passkeys.spec.ts sends real ones. */
const passkeyAnswer = (path: string, headers = {}): Case => ({
  path,
  method: 'PUT',
  headers,
  body: { name: 'x', response: { id: 'x' } },
  ok: 400,
  state: nothing,
  answers: async (res) => expect(await res.text()).toContain('That passkey')
});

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

async function sql(query: string, values: unknown[] = []) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(query, values)).rows;
  } finally {
    await client.end();
  }
}

/** This worker's queue rows, so that it removes only its own. */
const OWNER = crypto.randomUUID();
test.afterAll(async () => void (await sql('DELETE FROM review_items WHERE owner_id = $1', [OWNER])));

/** A queue row of this run's own, of a kind the importer leaves alone. */
async function reviewRow(): Promise<[id: number, hash: string]> {
  const hash = crypto.randomUUID();
  const [{ id }] = await sql(
    "INSERT INTO review_items (kind, owner_id, ref, hu, content_hash, current) VALUES ('e2e',$2,'x','x',$1,true) RETURNING id",
    [hash, OWNER]
  );
  return [id, hash];
}

/** A correction on a row of this worker's own, by this account if one is given. */
async function flaggedRow(email: string | null = null): Promise<[id: number, hash: string]> {
  const [item, hash] = await reviewRow();
  const [{ id }] = await sql(
    `INSERT INTO content_reviews (item_id, content_hash, hu, verdict, note, reviewer_id)
     VALUES ($1,$2,'x','fix','x',(SELECT id FROM users WHERE email = $3)) RETURNING id`,
    [item, hash, email]
  );
  return [id, hash];
}

async function roleCase(action: 'grant' | 'remove', from: 'learner' | 'reviewer'): Promise<Case> {
  const email = newEmail();
  await exported(as(email)); // creates the account
  await sql('UPDATE users SET role = $2 WHERE email = $1', [email, from]);
  return {
    path: `/admin/reviewers?/${action}`,
    headers: as(ADMIN_EMAIL),
    body: form({ email }),
    ok: 200,
    state: () => sql('SELECT role FROM users WHERE email = $1', [email])
  };
}

/** A learner's POST about a dictionary word of the sample. */
async function word(path: string, more: Record<string, unknown> = {}) {
  const { entryId } = await (await fetch(`${base}/api/word?form=h%C3%A1z`)).json();
  return learner(path, { entryId, ...more });
}

async function classCase(action: 'assign' | 'preview' | 'join' | 'leave' | 'replaceCode' | 'removeMember'): Promise<Case> {
  const teacher = await learner('/classes?/create', form({ name: 'Evening class' }), 303);
  await own(teacher);
  const { id } = (await exported(teacher.headers!)).classes[0];
  const path = '/classes?/' + action;
  if (action === 'assign')
    return { ...teacher, path, body: form({ classId: id, item: 'lesson:a1-alphabet', due: '2030-01-15' }) };
  const codes = () => sql('SELECT join_code AS code FROM classes WHERE id = $1', [id]);
  if (action === 'replaceCode') return { ...teacher, path, body: form({ classId: id }), state: codes };
  const [{ code }] = await codes();
  const member = await learner(path, form({ code, classId: id, nickname: 'Sam', agree: 'yes' }), 303);
  if (action === 'preview')
    return { ...member, ok: 200, answers: async (res) => expect(await res.text()).toContain('Evening class') };
  if (action === 'leave' || action === 'removeMember') await own({ ...member, path: '/classes?/join' });
  if (action === 'removeMember')
    return { ...teacher, path, body: form({ classId: id, nickname: 'Sam' }), state: member.state };
  return member;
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

const ORAL = '/exams/sample-speaking';

/** A speaking exam that has just been started. */
async function oral() {
  const c = await learner(`${ORAL}/run?/start`, form({}), 303);
  await own(c);
  const attemptId: string = (await exported(c.headers!)).examAttempts[0].id;
  return { c, attemptId };
}

const PLAN = { exam: 'ecl', level: 'B1', date: new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10) };
const answer = { exerciseId: 'a1-smoke-test-ex1', result: 'wrong' };

/** Every form action and endpoint that changes something, and what a normal request to it looks like. */
const CASES: [name: string, make: () => Promise<Case>][] = [
  ['/api/attempts', () => learner('/api/attempts', answer)],
  [
    '/api/review',
    async () => {
      const c = await learner('/api/review', { srsItemId: '', result: 'correct' });
      await own({ ...c, path: '/api/attempts', body: answer });
      const { srsItemId, skill, modality, direction } = (await exported(c.headers!)).srs[0];
      return { ...c, body: { srsItemId, skill, modality, direction, result: 'correct' } };
    }
  ],
  ['/account?/reviewCap', () => learner('/account?/reviewCap', form({ cap: '12' }))],
  [
    '/review?/retry',
    async () => {
      const c = await learner('/review?/retry', form({ id: 'vocab:szia' }), 303);
      await own({ ...c, path: '/api/attempts', body: answer });
      await sql('UPDATE user_srs_state SET suspended_at = now() WHERE user_id = $1', [(await exported(c.headers!)).user.id]);
      return c;
    }
  ],
  [
    '/api/speech',
    () => {
      const body = new FormData();
      body.append('audio', new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' }), 'speech.webm');
      body.append('exerciseId', 'a1-alphabet-ex10');
      return learner('/api/speech', body);
    }
  ],
  [
    '/api/pronounce',
    async () => {
      const body = new FormData();
      const recording = readFileSync(new URL('./fixtures/recording/silence.webm', import.meta.url));
      body.append('audio', new Blob([new Uint8Array(recording)], { type: 'audio/webm' }), 'speech.webm');
      body.append('word', 'bal');
      body.append('other', 'bál');
      return {
        ...(await learner('/api/pronounce', body)),
        state: nothing,
        answers: async (res) => expect(await res.json()).toEqual({ other: true })
      };
    }
  ],
  [
    '/api/speak',
    async () => ({
      ...(await learner('/api/speak', { text: 'Szia!', voice: 'f' })),
      state: nothing,
      answers: async (res) => expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(0)
    })
  ],
  [
    '/api/conversation',
    () =>
      learner('/api/conversation', {
        action: 'say',
        sessionId: crypto.randomUUID(),
        scenarioId: 'a1-coffee',
        n: 0,
        text: 'Kérek egy kávét.'
      })
  ],
  [
    '/api/conversation/transcribe',
    async () => {
      const body = new FormData();
      const recording = readFileSync(new URL('./fixtures/recording/silence.webm', import.meta.url));
      body.append('audio', new Blob([new Uint8Array(recording)], { type: 'audio/webm' }), 'speech.webm');
      const c = await learner('/api/conversation/transcribe', body);
      // A recording is only read for a conversation that is open.
      await own({ ...c, path: '/api/conversation', body: { action: 'start', sessionId: crypto.randomUUID(), scenarioId: 'a1-coffee' } });
      return {
        ...c,
        state: nothing,
        answers: async (res) => expect((await res.json()).transcript).toBeTruthy()
      };
    }
  ],
  ['/api/tutor', () => learner('/api/tutor', { history: [{ role: 'user', content: 'Hello' }] })],
  ['/api/writing', () => learner('/api/writing', { promptId: 'a1-introduce-yourself', text: 'Szia!', eventId: crypto.randomUUID() })],
  [
    '/api/tutor/explain',
    async () => {
      const c = await learner('/api/tutor/explain', { exerciseId: answer.exerciseId, answer: 'x', result: 'wrong' });
      await own({ ...c, path: '/api/attempts', body: answer });
      return c;
    }
  ],
  ['/api/feedback', () => learner('/api/feedback', { message: 'Origin check test.' })],
  [
    '/api/progress/merge',
    () =>
      learner('/api/progress/merge', {
        events: [{ ...answer, eventId: crypto.randomUUID(), occurredAt: new Date().toISOString() }]
      })
  ],
  [
    '/signup',
    async () => {
      const email = newEmail();
      const body = form({ email, password: PASSWORD, ...(await signUpForm(base)) });
      return { path: '/signup', body, ok: 303, state: async () => (await post(signIn(email), base)).status };
    }
  ],
  [
    '/login',
    async () => {
      const email = newEmail();
      await signUp(email);
      return { ...signIn(email), ok: 303, state: nothing, answers: async (res) => expect(cookieOf(res)).toBeTruthy() };
    }
  ],
  [
    '/logout',
    async () => {
      const headers = { Cookie: await signUp(newEmail()) };
      return { path: '/logout', headers, body: form({}), ok: 303, state: () => exported(headers).catch(() => 'signed out') };
    }
  ],
  [
    '/forgot',
    async () => {
      const email = newEmail();
      const state = async () => (await exported(as(email))).resetRequests;
      return { path: '/forgot', body: form({ email }), ok: 200, state };
    }
  ],
  ['/language', () => learner('/language', form({ lang: 'de' }), 303)],
  ['/session', () => learner('/session', { segments: [[Date.now() - 60_000, Date.now()]] })],
  ['/?/minutes', () => learner('/?/minutes', form({ minutes: '10' }))],
  ['/classes?/create', () => learner('/classes?/create', form({ name: 'Morning class' }), 303)],
  ['/classes?/assign', () => classCase('assign')],
  ['/classes?/preview', () => classCase('preview')],
  ['/classes?/join', () => classCase('join')],
  ['/classes?/replaceCode', () => classCase('replaceCode')],
  ['/classes?/removeMember', () => classCase('removeMember')],
  ['/classes?/leave', () => classCase('leave')],
  ['/account?/delete', () => learner('/account?/delete', form({}), 303)],
  ['/account?/goal', () => learner('/account?/goal', form({ minutes: '20' }), 200)],
  [
    '/account?/confirm',
    async () => {
      const headers = { Cookie: await signUp(newEmail()) };
      const answers = async (res: Response) => expect(cookieOf(res, 'confirmed')).toBeTruthy();
      return { path: '/account?/confirm', headers, body: form({ password: PASSWORD }), ok: 200, state: nothing, answers };
    }
  ],
  [
    '/account?/recoveryCodes',
    async () => {
      const { confirmed, codesLeft } = await account();
      return { path: '/account?/recoveryCodes', headers: confirmed, body: form({}), ok: 200, state: codesLeft };
    }
  ],
  [
    '/account?/removePasskey',
    async () => {
      const { email, confirmed, page } = await account();
      const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await db.connect();
      const { rows } = await db.query(
        `INSERT INTO passkeys (user_id, credential_id, public_key, counter, transports, name)
         SELECT id, gen_random_uuid(), '', 0, '{}', 'Origin check key' FROM users WHERE email = $1 RETURNING id`,
        [email]
      );
      await db.end();
      const state = async () => (await page()).includes('Origin check key');
      return { path: '/account?/removePasskey', headers: confirmed, body: form({ id: rows[0].id }), ok: 200, state };
    }
  ],
  [
    '/login/recovery',
    async () => {
      const { recovery, codesLeft } = await withCode();
      return { ...recovery, ok: 303, state: codesLeft };
    }
  ],
  [
    '/account/password',
    async () => {
      const { email, recovery } = await withCode();
      const res = await post(recovery, base);
      const headers = { Cookie: `${cookieOf(res)}; ${cookieOf(res, 'new_password')}` };
      const state = async () => (await post(signIn(email), base)).status; // whether the old password works
      return { path: '/account/password', headers, body: form({ password: 'another long password' }), ok: 303, state };
    }
  ],
  [
    '/api/passkeys',
    async () => ({ path: '/api/passkeys', headers: (await account()).confirmed, body: {}, ok: 200, state: nothing, answers: givesChallenge })
  ],
  ['PUT /api/passkeys', async () => passkeyAnswer('/api/passkeys', (await account()).confirmed)],
  [
    '/api/passkeys/confirm',
    async () => ({ ...(await learner('/api/passkeys/confirm', {})), state: nothing, answers: givesChallenge })
  ],
  ['PUT /api/passkeys/confirm', async () => passkeyAnswer('/api/passkeys/confirm', as(newEmail()))],
  [
    '/api/passkeys/sign-in',
    async () => ({ path: '/api/passkeys/sign-in', body: {}, ok: 200, state: nothing, answers: givesChallenge })
  ],
  ['PUT /api/passkeys/sign-in', async () => passkeyAnswer('/api/passkeys/sign-in')],
  [
    '/admin/feedback?/resolve',
    async () => {
      const sender = await learner('/api/feedback', { message: 'Origin check test, for the admin.' });
      await own(sender);
      const { id } = (await exported(sender.headers!)).feedback[0];
      const body = form({ id, decision: 'rejected', note: '' });
      return { path: '/admin/feedback?/resolve', headers: as(ADMIN_EMAIL), body, ok: 303, state: sender.state };
    }
  ],
  ['/api/words/exposure', () => word('/api/words/exposure')],
  ['/api/words/reveal', () => word('/api/words/reveal')],
  ['/api/words/known', () => word('/api/words/known', { known: true })],
  ['/api/words/deck', () => word('/api/words/deck')],
  ['/api/placement', () => learner('/api/placement', { level: 'A2' })],
  ['/read/[storyId]/progress', () => learner('/read/story-reader-test/progress', { position: 1 })],
  ['/read/[storyId]/review', () => learner('/read/story-ending-test/review', {})],
  ['/exams/[track=track]/[topic]/review', () => learner('/exams/cultural-knowledge/symbols/review', {})],
  [
    '/api/read/analyze',
    async () => {
      // It writes nothing, so its answer shows that it ran.
      const answers = async (res: Response) => expect((await res.json()).summary.words).toBe(1);
      return { ...(await learner('/api/read/analyze', { text: 'Szia' })), state: nothing, answers };
    }
  ],
  ['/api/can-do', () => learner('/api/can-do', { id: 'a1-greet', done: true })],
  ['/exams/[examId=paper]/run?/start', () => learner(`${EXAM}?/start`, form({}), 303)],
  ['/exams/[examId=paper]/run?/finish', async () => (await exam('questions')).finish],
  ['/exams/[examId=paper]/run?/begin', async () => (await exam('listening', false)).begin],
  [
    '/exams/[examId=paper]/run/answer',
    async () => {
      const { attemptId, json } = await exam('questions');
      return json('/answer', { attemptId, sectionId: 'questions', answers: { shop: 0 }, revisions: { shop: 1 } });
    }
  ],
  [
    '/exams/[examId=paper]/run/play',
    async () => {
      const { attemptId, json } = await exam('listening');
      return json('/play', { attemptId, sectionId: 'listening', part: 0, voice: 'f' });
    }
  ],
  [
    '/exams/[examId=paper]/run/speak',
    async () => {
      const { c, attemptId } = await oral();
      return { ...c, ok: 200, path: `${ORAL}/run/speak`, body: { action: 'next', attemptId, sectionId: 'speaking', from: 0 } };
    }
  ],
  [
    '/exams/[examId=paper]/run/transcribe',
    async () => {
      const { c, attemptId } = await oral();
      const body = new FormData();
      const recording = readFileSync(new URL('./fixtures/recording/silence.webm', import.meta.url));
      body.append('audio', new Blob([new Uint8Array(recording)], { type: 'audio/webm' }), 'speech.webm');
      return {
        ...c,
        ok: 200,
        path: `${ORAL}/run/transcribe?attemptId=${attemptId}&sectionId=speaking`,
        body,
        state: nothing,
        answers: async (res) => expect((await res.json()).transcript).toBeTruthy()
      };
    }
  ],
  [
    '/exams/[examId=paper]/results/[attemptId]?/mark',
    async () => {
      const { c, attemptId } = await oral();
      const speak = (body: object) => own({ ...c, path: `${ORAL}/run/speak`, body: { attemptId, sectionId: 'speaking', ...body } });
      await speak({ action: 'next', from: 0 });
      await speak({ action: 'say', stage: 1, n: 0, text: 'Szeretek olvasni.', spoken: false });
      await own({ ...c, path: `${ORAL}/run?/finish`, body: form({ attemptId, sectionId: 'speaking', answers: '{}', revisions: '{}' }) });
      return { ...c, path: `${ORAL}/results/${attemptId}?/mark`, body: form({}), ok: 200 };
    }
  ],
  [
    '/exams/[examId=paper]/results/[attemptId]/mark',
    async () => {
      const { attemptId, finish, json } = await exam('listening');
      await own({ ...finish, body: form({ attemptId, sectionId: 'listening', answers: '{}', revisions: '{}' }) });
      // The sample has no written text, so there is nothing to mark and nothing changes.
      return {
        ...json('', {}),
        path: `/exams/sample-how-it-works/results/${attemptId}/mark`,
        state: nothing,
        answers: async (res) => expect(await res.json()).toEqual({ busy: false })
      };
    }
  ],
  ['/admin/resets?/reset', () => resetRequest('reset')],
  ['/admin/resets?/dismiss', () => resetRequest('dismiss')],
  [
    '/review-queue?/review',
    async () => {
      const headers = as(ADMIN_EMAIL);
      const [id, hash] = await reviewRow();
      return {
        path: '/review-queue?/review',
        headers,
        body: form({ item: String(id), state: '0.0', verdict: 'ok' }),
        ok: 303,
        state: () => sql('SELECT count(*)::int AS n FROM content_reviews WHERE content_hash = $1', [hash])
      };
    }
  ],
  ['/admin/reviewers?/grant', () => roleCase('grant', 'learner')],
  ['/admin/reviewers?/remove', () => roleCase('remove', 'reviewer')],
  [
    '/admin/reviews?/again',
    async () => {
      const [id, hash] = await flaggedRow();
      return {
        path: '/admin/reviews?/again',
        headers: as(ADMIN_EMAIL),
        body: form({ hash, state: `${id}.0` }),
        ok: 303,
        state: () => sql('SELECT dismissed_at FROM content_reviews WHERE id = $1', [id])
      };
    }
  ],
  [
    '/admin/reviews?/settle',
    async () => {
      const [id] = await flaggedRow();
      return {
        path: '/admin/reviews?/settle',
        headers: as(ADMIN_EMAIL),
        body: form({ id: String(id) }),
        ok: 303,
        state: () => sql('SELECT settled_at FROM content_reviews WHERE id = $1', [id])
      };
    }
  ],
  [
    '/review-queue?/undo',
    async () => {
      const email = newEmail();
      await exported(as(email)); // creates the account
      await sql("UPDATE users SET role = 'reviewer' WHERE email = $1", [email]);
      const [id] = await flaggedRow(email);
      return {
        path: '/review-queue?/undo',
        headers: as(email),
        body: form({ id: String(id) }),
        ok: 303,
        state: () => sql('SELECT dismissed_at FROM content_reviews WHERE id = $1', [id])
      };
    }
  ],
  ['/exams/plan?/save', () => learner('/exams/plan?/save', form(PLAN))],
  [
    '/exams/plan?/remove',
    async () => {
      const c = await learner('/exams/plan?/remove', form({}));
      await own({ ...c, path: '/exams/plan?/save', body: form(PLAN) });
      return c;
    }
  ],
  [
    '/admin/checks?/answer',
    async () => {
      const id = `e2e-origin-${crypto.randomUUID()}`;
      await sql(`INSERT INTO owner_checks (id, section, question) VALUES ($1, 'e2e', 'Is a cross-site answer refused?')`, [id]);
      return {
        path: '/admin/checks?/answer',
        headers: as(ADMIN_EMAIL),
        body: form({ id, answer: 'y' }),
        ok: 200,
        state: () => sql('SELECT answer, note, answered_at FROM owner_checks WHERE id = $1', [id])
      };
    }
  ]
];

for (const [name, make] of CASES) {
  test(`${name} refuses a cross-site request, changes nothing, and takes a normal one`, async () => {
    // The shared test stack offers no language to choose, and has no such address.
    const own = name === '/language' ? await startApp(WITH_LANGUAGES) : undefined;
    const at = own?.url ?? base;
    try {
      const c = await make();
      const before = await c.state();
      for (const [what, origin, withType, status] of [
        ['foreign origin', FOREIGN, true, 403],
        ['opaque origin', 'null', true, 403],
        ['no origin', null, true, 403],
        ['foreign origin, no content type', FOREIGN, false, 403],
        ['no origin, no content type', null, false, 403],
        ['own origin, no content type', at, false, 415]
      ] as const) {
        const res = await post(c, origin, withType, at);
        expect(res.status, what).toBe(status);
        expect(res.headers.getSetCookie(), what).toEqual([]);
      }
      expect(await c.state()).toEqual(before);

      const res = await post(c, at, true, at);
      expect(res.status).toBe(c.ok);
      if (c.answers) await c.answers(res);
      else expect(await c.state()).not.toEqual(before);
    } finally {
      own?.app.kill();
    }
  });
}

test('every action and endpoint that changes something is covered above', () => {
  // hooks.server.test.ts compares the same list with what the routes really export
  expect(CASES.map(([name]) => name).sort()).toEqual([...STATE_CHANGING].sort());
});

test('the delete-account form works', async ({ page }) => {
  const email = newEmail();
  await page.goto('/signup');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.waitForURL('**/learn');
  await page.goto('/account');
  await page.getByText('Delete my account').click();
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
    await page.waitForTimeout(2100); // the app refuses a sign-up sent within two seconds, and here no script waits for it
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
  let site: Awaited<ReturnType<typeof startApp>>;

  // The same build as production, whose public address (ORIGIN) is not the address it listens on.
  test.beforeAll(async () => void (site = await startApp({ NODE_ENV: 'production', ORIGIN: SITE })));
  test.afterAll(() => void site?.app.kill());

  test('only ORIGIN counts, never the Host or a forwarded header', async () => {
    const direct = site.url;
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

test('production without ORIGIN refuses every change and says why, and still serves pages', async () => {
  const { url, app } = await startApp({ NODE_ENV: 'production', ORIGIN: undefined }, undefined, 'pipe');
  try {
    let log = '';
    app.stderr!.on('data', (chunk) => (log += chunk));
    expect((await fetch(`${url}/login`)).status).toBe(200); // and startApp has seen /health answer 200
    // The adapter now makes the origin from the Host header, which fetch does not let us choose.
    const email = newEmail();
    const forged = (path: string, type: string, body: string) =>
      new Promise((resolve, reject) => {
        const headers = { Host: 'other.example.com', Origin: FOREIGN, 'Content-Type': type };
        const req = request(url + path, { method: 'POST', headers }, (res) => resolve(res.resume().statusCode));
        req.on('error', reject).end(body);
      });
    expect(await forged('/forgot', 'application/x-www-form-urlencoded', `email=${email}`)).toBe(403);
    expect(await forged('/api/passkeys/sign-in', 'application/json', '{}')).toBe(403);
    expect((await exported(as(email))).resetRequests).toEqual([]);
    await expect.poll(() => log).toContain('ORIGIN is not set');
  } finally {
    app.kill();
  }
});

test.describe('routes of other shapes', () => {
  let copy: string;
  let site: Awaited<ReturnType<typeof startApp>>;
  let log = '';
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    copy = copyApp();
    cpSync(fileURLToPath(new URL('fixtures/origin-check', import.meta.url)), join(copy, 'src/routes'), { recursive: true });
    await buildApp(copy);
    site = await startApp({}, copy, 'pipe');
    site.app.stderr!.on('data', (chunk) => (log += chunk));
  });
  test.afterAll(() => {
    site?.app.kill();
    rmSync(copy, { recursive: true, force: true });
  });

  test('an endpoint in JavaScript and a re-exported handler take JSON only; a page without a server file takes nothing', async () => {
    const send = (path: string, body: Body, method: 'POST' | 'PATCH' = 'POST', origin = site.url) =>
      post({ path, method, body }, origin, true, site.url).then((res) => res.status);
    for (const [path, method] of [['/fixture-js', 'POST'], ['/fixture-re-export', 'PATCH']] as const) {
      expect(await send(path, { a: 1 }, method), path).toBe(200);
      expect(await send(path, form({ a: '1' }), method), path).toBe(415);
      expect(await send(path, { a: 1 }, method, FOREIGN), path).toBe(403);
    }
    expect(await send('/fixture-page-only', form({}))).toBe(403);
    await expect.poll(() => log).toContain('/fixture-page-only');
    expect(await send('/no-such-address', form({}))).toBe(404);
  });
});
