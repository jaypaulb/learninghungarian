import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { beforeAll } from 'vitest';

/**
 * The address of an empty, migrated database beside the tests' own one, made on first use and kept.
 * It is emptied, never dropped: DROP DATABASE waits for a checkpoint of the whole server, which takes
 * half a minute while other worktrees are testing.
 */
export async function emptyDatabase(suffix: string): Promise<string> {
  const url = new URL(process.env.DATABASE_URL!);
  const name = `${url.pathname.slice(1)}_${suffix}`;
  const query = async (run: (client: pg.Client) => Promise<unknown>) => {
    const client = new pg.Client({ connectionString: url.href });
    await client.connect();
    await run(client).finally(() => client.end());
  };
  await query(async (client) => {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!rowCount) await client.query(`CREATE DATABASE ${name}`);
  });
  url.pathname = name;
  await query(async (client) => {
    // What a killed run left running would hold locks.
    await client.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()');
    await client.query('DROP SCHEMA IF EXISTS drizzle, public CASCADE');
    await client.query('CREATE SCHEMA public');
  });
  execFileSync('node', ['scripts/migrate.js'], { env: { ...process.env, DATABASE_URL: url.href } });
  return url.href;
}

/**
 * Gives the tests of this describe block a database of their own, in DATABASE_URL. For tests that
 * commit to rows other files read, or count rows other files add: all test files of a run share one
 * database and run at the same time.
 */
export function useOwnDatabase(suffix: string) {
  beforeAll(async () => {
    process.env.DATABASE_URL = await emptyDatabase(suffix); // of this file only: each runs in its own process
  }, 30_000);
}
