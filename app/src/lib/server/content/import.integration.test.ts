import { describe, it, expect, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDb } from '$lib/server/db';
import { useOwnDatabase } from '$lib/server/db/own-database';
import { sql } from 'drizzle-orm';
import type { PoolClient } from 'pg';
// plain-JS module shared with the scripts
// @ts-ignore
import { contentTypes } from '../../../../scripts/content-types.mjs';

function runImport(contentDir: string) {
  return execFileSync('node', ['scripts/import-content.js'], {
    env: { ...process.env, CONTENT_DIR: contentDir, IMPORT_DRAFTS: '1' },
    encoding: 'utf8'
  });
}

async function snapshot() {
  const db = getDb();
  const rows = await db.execute(sql`
    SELECT (SELECT count(*) FROM modules) AS modules,
           (SELECT count(*) FROM lessons) AS lessons,
           (SELECT count(*) FROM exercises) AS exercises,
           (SELECT count(*) FROM content_blocks) AS blocks,
           (SELECT count(*) FROM srs_items) AS srs,
           (SELECT provenance->>'contentHash' FROM lessons WHERE id='a1-smoke-test') AS hash`);
  return rows.rows[0];
}

// Requires DATABASE_URL pointing at a running, migrated Postgres.
describe.skipIf(!process.env.DATABASE_URL)('content import', { timeout: 30_000 }, () => {
  useOwnDatabase('content'); // these tests commit changed content and count every row

  it('imports the repo content and is idempotent', async () => {
    const out1 = runImport('content');
    expect(out1).toContain('Content import OK');
    const s1 = await snapshot();
    expect(Number(s1.lessons)).toBeGreaterThanOrEqual(1);
    expect(Number(s1.exercises)).toBeGreaterThanOrEqual(3);

    const out2 = runImport('content');
    expect(out2).toContain('Content import OK');
    expect(await snapshot()).toEqual(s1);
  });

  it('rejects content changes without a version bump (drift guard)', async () => {
    runImport('content');
    const dir = mkdtempSync(join(tmpdir(), 'content-drift-'));
    cpSync('content', dir, { recursive: true });
    const lessonPath = join(dir, 'A1/foundation/smoke-test.yaml');
    writeFileSync(lessonPath, readFileSync(lessonPath, 'utf8').replace('Hogy vagy?', 'Mi újság?'));
    expect(() => runImport(dir)).toThrow(/drift guard|bump 'version:'/s);
  });

  it('imports changed skill tags without a version bump', async () => {
    runImport('content');
    const dir = mkdtempSync(join(tmpdir(), 'content-retag-'));
    cpSync('content', dir, { recursive: true });
    const lessonPath = join(dir, 'A1/foundation/smoke-test.yaml');
    writeFileSync(
      lessonPath,
      readFileSync(lessonPath, 'utf8')
        .replace('defaultSkills: [greetings]', 'defaultSkills: [pronouns]') // ex1 takes the default
        .replace('skills: [to-be]', 'skills: [family]') // ex5 has its own
    );
    const tags = async () =>
      (
        await getDb().execute(sql`SELECT tag FROM exercise_tags
          WHERE exercise_id IN ('a1-smoke-test-ex1', 'a1-smoke-test-ex5') ORDER BY exercise_id`)
      ).rows.map((r) => r.tag);
    expect(runImport(dir)).toContain('Content import OK');
    expect(await tags()).toEqual(['pronouns', 'family']);
    runImport('content');
    expect(await tags()).toEqual(['greetings', 'to-be']);
  });

  it('imports changed links without a version bump, and refuses one that leads nowhere', async () => {
    runImport('content');
    const dir = mkdtempSync(join(tmpdir(), 'content-links-'));
    cpSync('content', dir, { recursive: true });
    const lessonPath = join(dir, 'A1/foundation/smoke-test.yaml');
    const lesson = readFileSync(lessonPath, 'utf8');
    const stored = async () => (await getDb().execute(sql`SELECT links FROM lessons WHERE id = 'a1-smoke-test'`)).rows[0].links;
    expect(await stored()).toEqual({});
    writeFileSync(lessonPath, `${lesson}links:\n  drills: [drill-accusative]\n`);
    expect(runImport(dir)).toContain('Content import OK');
    expect(await stored()).toEqual({ drills: ['drill-accusative'] });
    writeFileSync(lessonPath, `${lesson}links:\n  drills: [drill-nowhere]\n`);
    expect(() => runImport(dir)).toThrow(/links\.drills: there is no "drill-nowhere"/);
    runImport('content');
    expect(await stored()).toEqual({});
  });

  it('rejects invalid exercise payloads with a useful error', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'content-invalid-'));
    cpSync('content', dir, { recursive: true });
    const lessonPath = join(dir, 'A1/foundation/smoke-test.yaml');
    writeFileSync(
      lessonPath,
      readFileSync(lessonPath, 'utf8').replace('correctIndex: 0', 'correctIndex: notanumber')
    );
    expect(() => runImport(dir)).toThrow(/mcq/);
  });

  it('produces the same rows for the fixture lesson as the pre-registry importer', async () => {
    runImport('content');
    const db = getDb();
    const lesson = sql`'a1-smoke-test'`;
    const dump = {
      lessons: (await db.execute(sql`SELECT to_jsonb(l) - 'created_at' - 'updated_at' AS r FROM lessons l WHERE id = ${lesson}`)).rows,
      exercises: (await db.execute(sql`SELECT to_jsonb(e) - 'created_at' - 'updated_at' AS r FROM exercises e WHERE lesson_id = ${lesson} ORDER BY position`)).rows,
      content_blocks: (await db.execute(sql`SELECT to_jsonb(b) - 'id' AS r FROM content_blocks b WHERE lesson_id = ${lesson} ORDER BY position`)).rows,
      srs_items: (await db.execute(sql`SELECT to_jsonb(s) - 'created_at' - 'entry_id' AS r FROM srs_items s WHERE id IN
        (SELECT x.srs_item_id FROM exercise_srs_items x JOIN exercises e ON e.id = x.exercise_id WHERE e.lesson_id = ${lesson}) ORDER BY id`)).rows
    };
    await expect(JSON.stringify(dump, null, 2) + '\n').toMatchFileSnapshot('./fixture-rows.snapshot.json');
  });

  it('rejects a top-level folder that no content type claims', () => {
    const dir = mkdtempSync(join(tmpdir(), 'content-unknown-'));
    cpSync('content', dir, { recursive: true });
    mkdirSync(join(dir, 'storys'));
    expect(() => runImport(dir)).toThrow(/storys: no content type claims this folder/);
  });

  it('imports a second registered content type in the same run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'content-second-'));
    cpSync('content', dir, { recursive: true });
    mkdirSync(join(dir, 'fake'));
    const fake = {
      name: 'fake',
      folders: ['fake'],
      discover: () => ['ran'],
      importAll: async (client: PoolClient, docs: string[]) => {
        await client.query("INSERT INTO app_meta (key, value) VALUES ('fake-type', $1)", [docs[0]]);
        return `${docs.length} fakes`;
      },
      audioStrings: () => [],
      hungarianStrings: () => [],
      items: () => []
    };
    // the driver is a script, so register in this process and import it here
    contentTypes.push(fake);
    vi.stubEnv('CONTENT_DIR', dir);
    vi.stubEnv('IMPORT_DRAFTS', '1');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const db = getDb();
    try {
      await db.execute(sql`DELETE FROM app_meta WHERE key = 'fake-type'`);
      // @ts-ignore plain script without types
      await import('../../../../scripts/import-content.js');
      expect(log).toHaveBeenCalledWith(expect.stringMatching(/lessons, .*; 1 fakes\.$/));
      const rows = await db.execute(sql`SELECT value FROM app_meta WHERE key = 'fake-type'`);
      expect(rows.rows).toEqual([{ value: 'ran' }]);
    } finally {
      contentTypes.pop();
      log.mockRestore();
      vi.unstubAllEnvs();
      await db.execute(sql`DELETE FROM app_meta WHERE key = 'fake-type'`);
    }
  });
});
