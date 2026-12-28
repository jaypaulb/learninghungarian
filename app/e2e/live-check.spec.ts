// scripts/live-check.mjs runs against the live site. When something fails there, it must not print the
// password it made up, and must not leave its account behind. A proxy in front of the app makes it fail.
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { test, expect } from './helpers/test';
import { startApp } from './helpers/app';

const SCRIPT = fileURLToPath(new URL('../../scripts/live-check.mjs', import.meta.url));
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
type Fault = (request: IncomingMessage, reply: ServerResponse, page: string) => string | null;

/** Runs the script with `fault` between it and the app: it returns the page to send, or null when it dealt with it. */
async function liveCheck(fault: Fault) {
  let target = '';
  let address = ''; // of the account the script asked for
  const proxy = http.createServer((request, reply) => {
    const headers = { ...request.headers, 'accept-encoding': 'identity' };
    const forwarded = http.request(target + request.url, { method: request.method, headers }, (answer) => {
      const parts: Buffer[] = [];
      answer.on('data', (part) => parts.push(part)).on('end', () => {
        const body = Buffer.concat(parts);
        const isPage = /^(text\/html|application\/json)/.test(answer.headers['content-type'] ?? ''); // a form's answer is JSON
        const page = isPage ? fault(request, reply, body.toString()) : body;
        if (page === null) return;
        const { 'content-length': _, ...rest } = answer.headers;
        reply.writeHead(answer.statusCode!, rest).end(page);
      });
    });
    if (request.method === 'POST' && request.url === '/signup') {
      request.on('data', (part) => (address ||= new URLSearchParams(String(part)).get('email') ?? ''));
    }
    request.pipe(forwarded);
  });
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  const url = `http://localhost:${(proxy.address() as AddressInfo).port}`;
  const production = { NODE_ENV: 'production', IMPORT_DRAFTS: undefined, PUBLIC_FEATURES: '', AI_PROVIDER: undefined, ORIGIN: url };
  const site = await startApp(production);
  target = site.url;
  const folder = mkdtempSync(join(tmpdir(), 'lh-live-check-'));
  try {
    return await new Promise<{ code: number; output: string; address: string }>((resolve) => {
      execFile(process.execPath, [SCRIPT, url, folder], { env: { ...process.env, DEBUG: 'pw:api' }, maxBuffer: 1e8 }, (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr, address })
      );
    });
  } finally {
    site.app.kill();
    proxy.closeAllConnections();
    proxy.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Whether the account is still there. Removes it, so that a failing test leaves nothing either. */
async function leftBehind(address: string) {
  expect(address).toContain('release-check-');
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const { rowCount } = await db.query('DELETE FROM users WHERE email = $1', [address]);
  await db.end();
  return rowCount === 1;
}

test.describe.configure({ mode: 'parallel', timeout: 120_000 });

test('a healthy site passes, but for the draft lesson that only this database has', async () => {
  const { code, output, address } = await liveCheck((_request, _reply, page) => page);
  expect(output).toContain('ok      a review grade is saved');
  expect(output).toContain('ok      the throwaway account is deleted');
  expect(output).not.toMatch(UUID); // DEBUG=pw:api is set
  // the proxy above takes the compression out
  expect(output).toMatch(/2 FAILED:\n- pages are sent compressed \(no\)\n- \/learn\/a1-smoke-test answers 404 \(got 200\)\n$/);
  expect(code).toBe(1);
  expect(await leftBehind(address)).toBe(false);
});

test('a sign-up whose answer never arrives still leaves no account', async () => {
  let committed = false;
  const { code, output, address } = await liveCheck((request, _reply, page) => {
    const first = !committed && request.url === '/learn' && !!request.headers.cookie?.includes('session=');
    if (!first) return page;
    committed = true;
    return null; // the account exists, and the page after it hangs
  });
  expect(committed).toBe(true);
  expect(code).toBe(1);
  expect(output).toMatch(/FAILED {2}page\.waitForURL: Timeout/);
  expect(output).toContain('ok      the throwaway account is deleted');
  expect(output).not.toMatch(UUID);
  expect(await leftBehind(address)).toBe(false);
});

test('a field that takes no password does not get it printed, and a failed clean-up is reported', async () => {
  const { code, output, address } = await liveCheck((request, _reply, page) =>
    request.url === '/login' ? page.replaceAll('type="password"', 'type="password" readonly') : page
  );
  expect(code).toBe(1);
  expect(output).toMatch(/FAILED {2}locator\.fill: Timeout/);
  expect(output).toContain(`- clean-up: the account ${address} may still exist, delete it by hand`);
  expect(output).not.toMatch(UUID);
  expect(await leftBehind(address)).toBe(true);
});

test('being refused for another reason than the password does not prove that the account is gone', async () => {
  const { code, output, address } = await liveCheck((_request, _reply, page) =>
    page.replace('Email or password is not right.', 'Too many attempts. Wait 15 minutes and try again.')
  );
  expect(code).toBe(1);
  expect(output).toContain(`- clean-up: the account ${address} may still exist`);
  expect(output).toContain('answered "Too many attempts.');
  expect(output).not.toContain('the throwaway account is deleted');
  expect(await leftBehind(address)).toBe(false);
});
