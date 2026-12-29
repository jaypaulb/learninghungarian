import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { takeImportTurn } from '../../../../scripts/import-lock.mjs';

// Keep the allowance for three sequential imports on a busy shared database.
describe.skipIf(!process.env.DATABASE_URL)('imports at the same moment', { timeout: 180_000 }, () => {
  useOwnDatabase('lock');

  it('take turns, so that none ends in a deadlock', async () => {
    // Two releases of the source, in another order: without turns each locks words the other needs next.
    const lines = readFileSync('scripts/dict/sample-hu.jsonl', 'utf8').trim().split('\n', 160);
    const dir = mkdtempSync(join(tmpdir(), 'import-lock-'));
    // One real drill keeps discovery before the lock independent of the size of the course.
    for (const path of ['skills.yaml', 'drills/prefix-position.yaml']) {
      cpSync(join('content', path), join(dir, path));
    }
    const file = (name: string, content: string[]) => {
      writeFileSync(join(dir, name), content.join('\n') + '\n');
      return join(dir, name);
    };
    const run = (...args: string[]) =>
      new Promise<string>((resolve) => {
        const child = spawn('node', args, { env: { ...process.env, CONTENT_DIR: dir } });
        let out = '';
        child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (out += d));
        child.on('close', (code) => resolve(`exit ${code}: ${out}`));
      });

    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    let imports: Promise<string>[] = [];
    try {
      await takeImportTurn(client);
      imports = [
        run('scripts/dict/import-kaikki.mjs', '--file', file('a.jsonl', lines.slice(40))),
        run('scripts/dict/import-kaikki.mjs', '--file', file('b.jsonl', lines.slice(0, -40).reverse())),
        run('scripts/import-content.js')
      ];
      // All three wait for the turn this test holds.
      const waiting = "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'advisory'";
      await expect.poll(async () => (await client.query(waiting)).rows[0].n, { timeout: 60_000 }).toBe(3);
    } finally {
      await client.end();
    }
    for (const result of await Promise.all(imports)) expect(result).toMatch(/^exit 0: /);
  });
});
