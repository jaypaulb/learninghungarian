import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('hides the machine\'s interfaces, passes the test stack through and keeps the exit code', async () => {
  const server = createServer((_, res) => res.end('hello')).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const script = `fetch(process.env.SMOKE_BASE_URL).then((r) => r.text()).then((text) => {
    console.log(JSON.stringify({ text, interfaces: Object.keys(require('os').networkInterfaces()) }));
    process.exitCode = 7;
  })`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../../scripts/private-network.mjs', import.meta.url)), process.execPath, '-e', script], {
    env: { ...process.env, SMOKE_BASE_URL: `http://localhost:${(server.address() as AddressInfo).port}`, DATABASE_URL: '' }
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  const code = await new Promise((resolve) => child.on('close', resolve));
  server.close();

  expect(code, err).toBe(7);
  const seen = JSON.parse(out);
  expect(seen.text).toBe('hello');
  // On a machine that does not allow it, the script says so and runs the command anyway.
  if (!err.includes('does not allow a private network')) {
    expect(seen.interfaces.filter((i: string) => !['lo', 't0', 't1'].includes(i))).toEqual([]);
  }
});
