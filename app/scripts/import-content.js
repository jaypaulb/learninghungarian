// Idempotent content importer: content/ -> Postgres, one content type at a time
// (see content-types.mjs). Runs in the entrypoint after migrations (content ships
// inside the image), and locally via `npm run content:import`. Single
// transaction: any validation or drift error aborts the whole import.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { checkLessonLinks, contentTypes } from './content-types.mjs';
import { loadManifest, reportTimings } from './audio-manifest.mjs';
import { syncReviewItems } from './review-items.mjs';
import { takeImportTurn } from './import-lock.mjs';

const CONTENT_DIR = process.env.CONTENT_DIR ?? 'content';
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is not set');

// ---- discover + validate everything before touching the DB ----
const claimed = new Set(contentTypes.flatMap((t) => t.folders));
for (const dir of readdirSync(CONTENT_DIR).sort()) {
  if (statSync(join(CONTENT_DIR, dir)).isDirectory() && !claimed.has(dir)) {
    throw new Error(`${join(CONTENT_DIR, dir)}: no content type claims this folder (see content-types.mjs)`);
  }
}
const includeDrafts = Boolean(process.env.IMPORT_DRAFTS);
const found = contentTypes.map((type) => ({ type, docs: type.discover(CONTENT_DIR, { includeDrafts }) }));
const docsOf = Object.fromEntries(found.map(({ type, docs }) => [type.name, docs]));
checkLessonLinks(docsOf.course.lessons, docsOf);

// ---- import in one transaction ----
const pool = new pg.Pool({ connectionString });
const client = await pool.connect();
try {
  await takeImportTurn(client);
  await client.query('BEGIN');
  const summaries = [];
  for (const { type, docs } of found) summaries.push(await type.importAll(client, docs));
  summaries.unshift(await syncReviewItems(client, found, { contentDir: CONTENT_DIR, manifest: loadManifest() }));
  await client.query('COMMIT');
  console.log(`Content import OK: ${summaries.join('; ')}.`);
  reportTimings(loadManifest());
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  client.release();
  await pool.end();
}
