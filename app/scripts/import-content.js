// Idempotent content importer: YAML in content/ -> Postgres.
// Runs in the entrypoint after migrations (content ships inside the image),
// and locally via `npm run content:import`. Single transaction: any
// validation or drift error aborts the whole import.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parse } from 'yaml';
import pg from 'pg';
import { lessonSchema, moduleSchema, assessmentSchema, PAYLOAD_SCHEMA_VERSION } from './content-schema.mjs';
import { audioUrlFor } from './audio-lib.mjs';
import { existsSync } from 'node:fs';

// Audio enrichment: deterministic URL from the Hungarian text; the file must
// exist in static/audio (run `npm run audio:generate`) or the import fails —
// no silent 404s in lessons.
const AUDIO_DIR = process.env.AUDIO_DIR ?? 'static/audio';
function withAudio(text, context) {
  const url = audioUrlFor(text);
  for (const dir of ['f', 'm']) {
    if (!existsSync(join(AUDIO_DIR, dir, url.split('/').pop()))) {
      throw new Error(`${context}: missing ${dir} audio for "${text}" — run npm run audio:generate`);
    }
  }
  return url;
}
function enrichPayload(type, payload, context) {
  if (type === 'card_flip') return { ...payload, audioUrl: withAudio(payload.front, context) };
  if (type === 'listening') return { ...payload, audioUrl: withAudio(payload.audioText, context) };
  if (type === 'speaking') return { ...payload, audioUrl: withAudio(payload.promptText, context) };
  return payload;
}

const CONTENT_DIR = process.env.CONTENT_DIR ?? 'content';
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is not set');

function contentHash(obj) {
  return createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 16);
}

function loadYaml(path) {
  try {
    return parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Error(`${path}: ${e.message}`);
  }
}

// ---- discover + validate everything before touching the DB ----
const modules = [];
const lessons = [];
const assessments = [];
for (const tierDir of readdirSync(CONTENT_DIR).sort()) {
  const tierPath = join(CONTENT_DIR, tierDir);
  if (!statSync(tierPath).isDirectory()) continue;
  const assessFile = join(tierPath, '_assessment.yaml');
  try {
    statSync(assessFile);
    const a = assessmentSchema.parse(loadYaml(assessFile));
    if (a.tier !== tierDir) throw new Error(`${assessFile}: tier ${a.tier} != directory ${tierDir}`);
    assessments.push(a);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e; // missing assessment is fine; bad one is not
  }
  for (const modDir of readdirSync(tierPath).sort()) {
    const modPath = join(tierPath, modDir);
    if (!statSync(modPath).isDirectory()) continue;
    const modFile = join(modPath, '_module.yaml');
    const mod = moduleSchema.parse(loadYaml(modFile));
    if (mod.tier !== tierDir) throw new Error(`${modFile}: tier ${mod.tier} != directory ${tierDir}`);
    modules.push(mod);
    for (const f of readdirSync(modPath).sort()) {
      if (!f.endsWith('.yaml') || f === '_module.yaml') continue;
      const lessonFile = join(modPath, f);
      const parsed = lessonSchema.safeParse(loadYaml(lessonFile));
      if (!parsed.success) {
        throw new Error(`${lessonFile}:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
      }
      // Draft lessons (the pipeline smoke-test fixture) are never published; dev and tests opt in.
      if (parsed.data.status === 'draft' && !process.env.IMPORT_DRAFTS) continue;
      lessons.push({ ...parsed.data, moduleId: mod.id, file: lessonFile });
    }
  }
}

const exerciseIds = new Set();
for (const l of lessons)
  for (const ex of l.exercises) {
    const globalId = `${l.id}-${ex.id}`;
    if (exerciseIds.has(globalId)) throw new Error(`duplicate exercise id ${globalId}`);
    exerciseIds.add(globalId);
  }

// ---- import in one transaction ----
const pool = new pg.Pool({ connectionString });
const client = await pool.connect();
try {
  await client.query('BEGIN');

  for (const m of modules) {
    await client.query(
      `INSERT INTO modules (id, tier, title, description, position)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (id) DO UPDATE SET tier=$2, title=$3, description=$4, position=$5`,
      [m.id, m.tier, m.title, m.description ?? null, m.position]
    );
  }

  for (const l of lessons) {
    const hash = contentHash({ blocks: l.blocks, exercises: l.exercises, srsItems: l.srsItems });
    const existing = await client.query(
      'SELECT content_version, provenance FROM lessons WHERE id=$1',
      [l.id]
    );
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      const oldHash = row.provenance?.contentHash;
      if (row.content_version === l.version && oldHash && oldHash !== hash) {
        throw new Error(
          `${l.file}: content changed but version still ${l.version} — bump 'version:' (drift guard)`
        );
      }
    }
    const provenance = { ...l.provenance, contentHash: hash };
    await client.query(
      `INSERT INTO lessons (id, module_id, position, title, objectives, prerequisites, skill_tags,
                            status, content_version, sources, provenance, estimated_minutes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (id) DO UPDATE SET module_id=$2, position=$3, title=$4, objectives=$5,
         prerequisites=$6, skill_tags=$7, status=$8, content_version=$9, sources=$10,
         provenance=$11, estimated_minutes=$12`,
      [
        l.id, l.moduleId, l.position, l.title,
        JSON.stringify(l.objectives), JSON.stringify(l.prerequisites), JSON.stringify(l.skills),
        l.status, l.version, JSON.stringify(l.sources), JSON.stringify(provenance),
        l.minutes ?? null
      ]
    );

    // Blocks are positional: replace wholesale for this lesson.
    await client.query('DELETE FROM content_blocks WHERE lesson_id=$1', [l.id]);
    for (let i = 0; i < l.blocks.length; i++) {
      let payload = l.blocks[i].payload;
      if (l.blocks[i].type === 'example' && payload.hungarian) {
        payload = { ...payload, audioUrl: withAudio(payload.hungarian, `${l.file} block ${i}`) };
      }
      if (l.blocks[i].type === 'table' && payload.audioColumns) {
        const audio = payload.rows.map((row) =>
          row.map((cell, c) => (payload.audioColumns.includes(c) ? withAudio(cell, `${l.file} block ${i}`) : null))
        );
        payload = { ...payload, audio };
      }
      await client.query(
        'INSERT INTO content_blocks (lesson_id, position, type, payload) VALUES ($1,$2,$3,$4)',
        [l.id, i, l.blocks[i].type, JSON.stringify(payload)]
      );
    }

    for (const s of l.srsItems) {
      // vocab fronts are Hungarian (get audio); grammar fronts are English.
      const payload =
        s.id.startsWith('vocab:') && s.payload.front
          ? { ...s.payload, audioUrl: withAudio(s.payload.front, `${l.file} srs ${s.id}`) }
          : s.payload;
      await client.query(
        `INSERT INTO srs_items (id, kind, payload) VALUES ($1,$2,$3)
         ON CONFLICT (id) DO UPDATE SET kind=$2, payload=$3`,
        [s.id, s.id.split(':')[0], JSON.stringify(payload)]
      );
    }

    for (let i = 0; i < l.exercises.length; i++) {
      const ex = l.exercises[i];
      const globalId = `${l.id}-${ex.id}`;
      await client.query(
        `INSERT INTO exercises (id, lesson_id, assessment_id, position, type,
                                payload_schema_version, payload, content_version)
         VALUES ($1,$2,NULL,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO UPDATE SET lesson_id=$2, position=$3, type=$4,
           payload_schema_version=$5, payload=$6, content_version=$7`,
        [globalId, l.id, i, ex.type, PAYLOAD_SCHEMA_VERSION, JSON.stringify(enrichPayload(ex.type, ex.payload, `${l.file} ${ex.id}`)), l.version]
      );
      await client.query('DELETE FROM exercise_srs_items WHERE exercise_id=$1', [globalId]);
      for (const srsId of ex.srs) {
        await client.query(
          'INSERT INTO exercise_srs_items (exercise_id, srs_item_id) VALUES ($1,$2)',
          [globalId, srsId]
        );
      }
    }
  }

  for (const a of assessments) {
    await client.query(
      `INSERT INTO assessments (id, tier, title, description, position)
       VALUES ($1,$2,$3,$4,0)
       ON CONFLICT (id) DO UPDATE SET tier=$2, title=$3, description=$4`,
      [a.id, a.tier, a.title, a.description ?? null]
    );
    for (let i = 0; i < a.exercises.length; i++) {
      const ex = a.exercises[i];
      const globalId = `${a.id}-${ex.id}`;
      await client.query(
        `INSERT INTO exercises (id, lesson_id, assessment_id, position, type,
                                payload_schema_version, payload, content_version)
         VALUES ($1,NULL,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO UPDATE SET assessment_id=$2, position=$3, type=$4,
           payload_schema_version=$5, payload=$6, content_version=$7`,
        [globalId, a.id, i, ex.type, PAYLOAD_SCHEMA_VERSION, JSON.stringify(enrichPayload(ex.type, ex.payload, `assessment ${a.id} ${ex.id}`)), a.version]
      );
    }
  }

  // Orphan check: DB rows whose IDs vanished from the repo (warn, never delete).
  const repoLessonIds = lessons.map((l) => l.id);
  const orphans = await client.query(
    repoLessonIds.length > 0
      ? { text: 'SELECT id FROM lessons WHERE NOT (id = ANY($1))', values: [repoLessonIds] }
      : { text: 'SELECT id FROM lessons', values: [] }
  );
  for (const row of orphans.rows) console.warn(`WARN orphan lesson in DB not in repo: ${row.id}`);

  await client.query('COMMIT');
  console.log(
    `Content import OK: ${modules.length} modules, ${lessons.length} lessons, ${exerciseIds.size} exercises, ${assessments.length} assessments.`
  );
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  client.release();
  await pool.end();
}
