import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { cpSync, mkdtempSync, symlinkSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect } from '@playwright/test';

const APP = fileURLToPath(new URL('../..', import.meta.url));

/** A copy of the app's sources in a temporary folder, to change and then build. The caller removes it. */
export function copyApp(): string {
  const copy = mkdtempSync(join(tmpdir(), 'lh-app-'));
  // The app imports a few modules from scripts/, and some pages read content/ when built.
  for (const name of ['src', 'scripts', 'content', 'i18n', 'package.json', 'tsconfig.json', 'svelte.config.js', 'vite.config.ts', 'tailwind.config.js', 'postcss.config.js']) {
    cpSync(join(APP, name), join(copy, name), { recursive: true });
  }
  symlinkSync(join(APP, 'node_modules'), join(copy, 'node_modules'));
  return copy;
}

export async function buildApp(cwd: string) {
  await promisify(execFile)(process.execPath, [join(APP, 'node_modules/vite/bin/vite.js'), 'build'], { cwd });
}

/**
 * Starts the built app in `cwd` on a free port, in test mode unless `overrides` says otherwise. For
 * settings read when the app starts, which the shared test stack cannot vary.
 */
export async function startApp(
  overrides: Record<string, string | undefined>,
  cwd = APP,
  stderr: 'inherit' | 'pipe' = 'inherit', // 'pipe' to read what the app logs
  stdout: 'ignore' | 'pipe' = 'ignore' // 'pipe' only if it is read: a full pipe stops the app
): Promise<{ url: string; app: ChildProcess }> {
  const port = await new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
  const url = `http://localhost:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(port), ORIGIN: url };
  for (const name of ['DEV_USER_EMAIL', 'ADMIN_EMAILS', 'SMTP_PASS', 'PUBLIC_UMAMI_URL', 'PUBLIC_UMAMI_SITE_ID']) delete env[name];
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) delete env[name];
    else env[name] = value;
  }
  const app = spawn(process.execPath, ['build'], { cwd, env, stdio: ['ignore', stdout, stderr] });
  await expect.poll(() => fetch(`${url}/health`).then((r) => r.status, () => 0), { timeout: 20_000 }).toBe(200);
  return { url, app };
}
