// Checks a deployed site in a headless browser, straight after a release, and saves screenshots.
// From app/ (it uses the Playwright there):
//   node ../scripts/live-check.mjs https://magyarul.example.com ../docs/screens/L0/live
// PUBLIC_IP=<address> goes in by the host's public address instead of what the local resolver says.
// It signs up a throwaway account, answers, grades a review, signs out and in, and deletes the account.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const { chromium } = createRequire(join(process.cwd(), 'x.js'))('@playwright/test');
const [base, out] = process.argv.slice(2);
if (!out) throw new Error('usage: live-check.mjs <address> <folder for the screenshots>');
mkdirSync(out, { recursive: true });
const { PUBLIC_IP, INSECURE } = process.env;
const map = PUBLIC_IP ? [`--host-resolver-rules=MAP ${new URL(base).hostname} ${PUBLIC_IP}`] : [];
const browser = await chromium.launch({ args: ['--mute-audio', ...map] });
// INSECURE=1: for a rehearsal stack without a real certificate
const page = await (await browser.newContext({ ignoreHTTPSErrors: !!INSECURE, viewport: { width: 1280, height: 800 } })).newPage();

let failed = 0;
const check = (ok, what) => {
  console.log(ok ? 'ok     ' : 'FAILED ', what);
  if (!ok) failed++;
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

const email = `release-check-${Date.now()}@example.com`;
const password = crypto.randomUUID();
async function submit(path, name) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await button(name, true).click();
  await page.waitForURL(`${base}/learn`);
  await page.goto(`${base}/account`);
  check(await page.getByText(email).first().isVisible(), `${path} signs in`);
}

let account = false;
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
  account = true;
  await go('/');
  check((await page.getByTestId('continue').getAttribute('href')) === '/learn/a1-alphabet', 'a new learner starts at the first A1 lesson');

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
  await button('flip review card').click();
  await saves(button('Knew it'), '/api/review', 'a review grade is saved');

  await button('Sign out').click();
  await page.waitForURL(`${base}/`);
  await page.goto(`${base}/account`);
  check(page.url() === `${base}/login`, 'signing out ends the session');
  await submit('/login', 'Sign in');
} catch (e) {
  check(false, e.message);
} finally {
  if (account) {
    try {
      await page.goto(`${base}/account`);
      if (page.url() === `${base}/login`) await submit('/login', 'Sign in');
      await page.getByText('Delete my account').click();
      await button('Really delete').click();
      await page.waitForURL(`${base}/`);
      await page.goto(`${base}/account`);
      check(page.url() === `${base}/login`, 'the throwaway account is deleted');
    } catch (e) {
      check(false, `the throwaway account ${email} may still exist: ${e.message}`);
    }
  }
  await browser.close();
}
console.log(failed ? `\n${failed} FAILED` : '\nAll live checks passed');
process.exit(failed ? 1 : 0);
