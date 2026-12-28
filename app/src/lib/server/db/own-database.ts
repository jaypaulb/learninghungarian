import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { getDb } from '.';

/**
 * Gives the tests of this describe block an empty, migrated database of their own, in DATABASE_URL.
 * For tests that commit to rows other files read, or count rows other files add: all test files of a
 * run share one database and run at the same time.
 */
export function useOwnDatabase(suffix: string) {
  // The block is also read when it is skipped, without a database.
  const url = new URL(process.env.DATABASE_URL ?? 'postgres://localhost/none');
  const admin = new pg.Client({ connectionString: url.href });
  const name = `${url.pathname.slice(1)}_${suffix}`;

  beforeAll(async () => {
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
    url.pathname = name;
    process.env.DATABASE_URL = url.href; // of this test file only: each runs in its own process
    execFileSync('node', ['scripts/migrate.js']);
  }, 30_000);

  afterAll(async () => {
    await (getDb().$client as pg.Pool).end();
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  });
}
