// Prepares the tests' database once, before any test file runs (globalSetup in vite.config.ts): imports
// the content, and removes the words that a killed run left behind. Test files run at the same time, so
// none of them may do either itself: a test of the importer makes a database of its own.
import { execFileSync } from 'node:child_process';
import pg from 'pg';

export default async () => {
  if (!process.env.DATABASE_URL) return;
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  // The address of every word a test makes; imported words have a real one.
  await client.query("DELETE FROM dict_entries WHERE source_url = 'x'").finally(() => client.end());
  execFileSync('node', ['scripts/import-content.js'], { env: { ...process.env, CONTENT_DIR: 'content', IMPORT_DRAFTS: '1' } });
};
