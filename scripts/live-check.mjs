// Checks a deployed site in a headless browser, straight after a release, and saves screenshots.
// From app/ (it uses the Playwright there):
//   node ../scripts/live-check.mjs https://magyarul.example.com ../docs/screens/L0/live
// PUBLIC_IP=<address> goes in by the host's public address instead of what the local resolver says.
// It signs up a throwaway account, answers, grades a review, signs out and in, and deletes the account,
// whatever failed in between. Exits with 1 if anything failed, the clean-up included, and lists what.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

delete process.env.DEBUG; // Playwright's own log would print the password as it is typed
const { chromium } = createRequire(join(process.cwd(), 'x.js'))('@playwright/test');
const [base, out] = process.argv.slice(2);
if (!out) throw new Error('usage: live-check.mjs <address> <folder for the screenshots>');
mkdirSync(out, { recursive: true });
const { PUBLIC_IP, INSECURE } = process.env;
const map = PUBLIC_IP ? [`--host-resolver-rules=MAP ${new URL(base).hostname} ${PUBLIC_IP}`] : [];
const browser = await chromium.launch({ args: ['--mute-audio', ...map] });
// INSECURE=1: for a rehearsal stack without a real certificate
const newPage = async () => {
  const context = await browser.newContext({ ignoreHTTPSErrors: !!INSECURE, viewport: { width: 1280, height: 800 } });
  context.setDefaultTimeout(15_000);
  return context.newPage();
};
let page = await newPage();

const email = `release-check-${Date.now()}-${crypto.randomUUID().slice(0, 8)}@example.com`;
const password = crypto.randomUUID();
/** The first line only: the rest of a Playwright error repeats typed values and request headers. */
const safe = (text) => String(text).split('\n')[0].replaceAll(password, '<password>').replace(/cookie\s*:.*/i, 'cookie: <hidden>');

const failures = [];
const check = (ok, what) => {
  console.log(ok ? 'ok     ' : 'FAILED ', safe(what));
  if (!ok) failures.push(safe(what));
};
page.on('pageerror', (e) => check(false, `script error on ${page.url()}: ${e.message}`));
async function go(path, status = 200) {
  const res = await page.goto(base + path, { waitUntil: 'networkidle' });
  check(res.status() === status, `${path} answers ${status} (got ${res.status()})`);
  return res;
}
async function shot(name) {
  for (const [width, height] of [[390, 844], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: join(out, `${name}-${width}.png`) });
  }
}
/** Presses the button, and checks the answer of the endpoint that saves it. */
async function saves(button, path, what) {
  const [res] = await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === path), button.click()]);
  check(res.ok(), `${what} (${path} answered ${res.status()})`);
}
const button = (name, exact = false) => page.getByRole('button', { name, exact });

let submitted = false; // from here on the account may exist, whatever this page got to see
async function submit(path, name) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  submitted ||= path === '/signup';
  await button(name, true).click();
  await page.waitForURL(`${base}/learn`);
  await page.goto(`${base}/account`);
  check(await page.getByText(email).first().isVisible(), `${path} signs in`);
}

try {
  const home = await go('/');
  check(!!home.headers()['content-encoding'], `pages are sent compressed (${home.headers()['content-encoding'] ?? 'no'})`);
  check(await page.getByRole('link', { name: 'Create a free account' }).isVisible(), 'the home page has the sign-up button');
  await shot('home');

  await go('/learn/a1-alphabet');
  await shot('lesson');
  const clip = await page.locator('audio').first().getAttribute('src');
  const part = await page.evaluate(async (src) => {
    const res = await fetch(src, { headers: { Range: 'bytes=0-99' }, cache: 'no-store' });
    return { status: res.status, cache: res.headers.get('cache-control') };
  }, clip);
  check(part.status === 206, `a byte range of ${clip} answers 206 (got ${part.status}, cache-control: ${part.cache ?? 'none'})`);

  for (const name of ['credits', 'help']) {
    await go(`/${name}`);
    await shot(name);
  }
  const xml = await (await go('/sitemap.xml')).text();
  check(xml.includes(`${base}/learn/a1-alphabet<`), `the sitemap has the lessons (${(xml.match(/<loc>/g) ?? []).length} addresses)`);
  await go('/learn/a1-smoke-test', 404); // the draft lesson of the tests

  await go('/signup');
  await submit('/signup', 'Create an account');
  await go('/');
  check((await page.getByTestId('continue').getAttribute('href'))?.split('?')[0] === '/learn/a1-alphabet', 'a new learner starts at the first A1 lesson');

  await go('/tutor');
  if (await page.getByTestId('tutor-unavailable').isVisible()) check(true, 'the tutor says that it is unavailable');
  else {
    await page.getByLabel('message').fill('What does nyolc mean?');
    await button('Send').click();
    await page.getByTestId('thinking').waitFor({ state: 'detached', timeout: 130_000 });
    const log = await page.getByTestId('chat-log').innerText();
    check(!log.includes('MOCK') && !(await page.getByTestId('tutor-error').isVisible()), 'the tutor gives a real reply');
  }
  await shot('tutor');

  await go('/learn/a1-alphabet');
  const card = page.locator('[data-exercise-id="a1-alphabet-ex4"]');
  await card.getByRole('button', { name: 'flip card' }).click();
  await saves(card.getByRole('button', { name: "Didn't know" }), '/api/attempts', 'an answer is saved');
  await go('/review');
  // Which kind of card comes first depends on the sentences and clips the site has.
  const flip = button('flip review card');
  const typed = page.locator('main form input[lang="hu"]');
  const choice = page.getByTestId('review-choice').getByRole('button');
  await flip.or(typed).or(choice.first()).waitFor();
  if (await flip.count()) {
    await flip.click();
    await saves(button('Knew it'), '/api/review', 'a review grade is saved');
  } else if (await typed.count()) {
    await typed.fill('nyolc');
    await saves(button('Check'), '/api/review', 'a typed review answer is saved');
  } else await saves(choice.first(), '/api/review', 'a chosen review answer is saved');

  await button('Sign out').click();
  await page.waitForURL(`${base}/`);
  await page.goto(`${base}/account`);
  check(page.url() === `${base}/login`, 'signing out ends the session');
  await submit('/login', 'Sign in');
} catch (e) {
  check(false, e.message);
}

// Clean up in a browser of its own: the one above may have been left in any state.
if (submitted) {
  try {
    await page.context().close();
    page = await newPage();
    const signIn = async () => {
      await page.goto(`${base}/login`, { waitUntil: 'networkidle' });
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Password').fill(password);
      await button('Sign in', true).click();
    };
    await signIn();
    await page.waitForURL(`${base}/learn`);
    const owner = await page.evaluate(async () => (await (await fetch('/account/export')).json()).user.email);
    if (owner !== email) throw new Error('signed in to another account than the one made here, so nothing was deleted');
    await page.goto(`${base}/account`, { waitUntil: 'networkidle' });
    await page.getByText('Delete my account').click();
    await button('Really delete').click();
    await page.waitForURL(`${base}/`);
    await signIn();
    // This answer only: "too many attempts", for one, would say nothing about the account.
    const answer = await page.getByRole('alert').innerText();
    if (answer.trim() !== 'Email or password is not right.') throw new Error(`signing in after the deletion answered "${answer.trim()}"`);
    check(page.url() === `${base}/login`, 'the throwaway account is deleted, and cannot sign in any more');
  } catch (e) {
    check(false, `clean-up: the account ${email} may still exist, delete it by hand (${safe(e.message)})`);
  }
}
await browser.close();
console.log(failures.length ? `\n${failures.length} FAILED:\n- ${failures.join('\n- ')}` : '\nAll live checks passed');
process.exit(failures.length ? 1 : 0);
