// Fails, naming the fix, if this worktree's database does not match app/drizzle/.
// scripts/verify.sh runs it so that a stale database is not mistaken for a broken test.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const fail = (problem, fix) => {
  console.error(`${problem}\nRun: ${fix}`);
  process.exit(1);
};

const { entries } = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8'));
const expected = new Map(
  entries.map(({ tag }) => [createHash('sha256').update(readFileSync(`drizzle/${tag}.sql`, 'utf8')).digest('hex'), tag])
);

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
let applied;
try {
  await client.connect();
  applied = (await client.query('SELECT hash FROM drizzle.__drizzle_migrations')).rows.map((r) => r.hash);
} catch (e) {
  fail(`Cannot read this worktree's database: ${e.message || e.code}`, 'scripts/dev-setup.sh');
}
await client.end();

if (applied.some((hash) => !expected.has(hash))) {
  fail('The database has a migration that is not in app/drizzle/ (regenerated, or from another branch).', 'scripts/dev-setup.sh --reset-db');
}
const pending = [...expected].filter(([hash]) => !applied.includes(hash)).map(([, tag]) => tag);
if (pending.length) fail(`Migrations not applied yet: ${pending.join(', ')}`, 'scripts/dev-setup.sh');
console.log(`Database matches app/drizzle/ (${applied.length} migrations).`);
