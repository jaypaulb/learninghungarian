// Imports the content into the tests' database once, before any test file runs (globalSetup in
// vite.config.ts). Test files run at the same time, so none of them may import into it itself: a test
// of the importer makes a database of its own.
import { execFileSync } from 'node:child_process';

export default () => {
  if (process.env.DATABASE_URL) execFileSync('node', ['scripts/import-content.js'], { env: { ...process.env, CONTENT_DIR: 'content', IMPORT_DRAFTS: '1' } });
};
