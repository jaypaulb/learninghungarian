// The registry of content types. Each type owns some top-level folders of content/:
// the importer and audio discovery only look there, through this list.
// How to add one: docs/content-authoring.md, "Adding a content type".
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parse } from 'yaml';
import { lessonSchema, moduleSchema, assessmentSchema, skillsSchema, examSchema, scenarioSchema, drillSchema, writingSchema, storySchema, culturalSchema, CITIZENSHIP_TOPICS, grammarLevelsSchema, grammarSchema, STORY_LEVELS, PAYLOAD_SCHEMA_VERSION } from './content-schema.mjs';
import { certainForm, fillSlot } from './drill-frames.mjs';
import { audioId } from './audio-lib.mjs';
import { loadManifest, requireAudio } from './audio-manifest.mjs';
import { loadImageManifest, requireIllustration } from './image-manifest.mjs';
import { attached, blockStrings, collector, exerciseStrings, filled, srsStrings } from './content-strings.mjs';
import { parseLevels, readLabelledLists, readThemes } from './dict/levels.mjs';
import { parseUsual } from './dict/usual.mjs';
import { IMPORTER } from './dict/import-kaikki.mjs';
import { passFile, passProblem } from './pass.mjs';

/**
 * @typedef {{ text: string, voices: import('./audio-lib.mjs').VoiceKind }} AudioString
 * @typedef {object} ContentType
 * @property {string} name
 * @property {string[]} folders top-level folders of content/ this type claims
 * @property {(contentDir: string, options: { includeDrafts: boolean }) => any} discover
 *   read and validate; throw on anything invalid. No database access.
 * @property {(client: import('pg').PoolClient, docs: any) => Promise<string>} importAll
 *   write inside the caller's transaction; returns a summary for the log.
 * @property {(docs: any) => AudioString[]} audioStrings
 * @property {(docs: any) => import('./content-strings.mjs').HungarianString[]} hungarianStrings
 *   every Hungarian string, for `content:qa`; `() => []` if there is none
 * @property {(docs: any) => import('./content-strings.mjs').ContentItem[]} items
 *   what `content:qa` checks for structure: exercises, example blocks, srs items
 * @property {(docs: any) => { text: string, en: string, file: string, owner: string, level: string }[]} [clips]
 *   words whose every clip a native listener confirms before it is used; `en` is shown with it
 * @property {false} [review] exclude ordinary strings from sentence review (review-items.mjs)
 * @property {string} [reviewKind] the kind its items have in the queue; the name if not set
 */

export function contentHash(/** @type {unknown} */ obj) {
  // `lang` marks are for content:qa, not content: see content-schema.mjs.
  const json = JSON.stringify(obj, (key, value) => (key === 'lang' ? undefined : value));
  return createHash('sha256').update(json).digest('hex').slice(0, 16);
}

export function loadYaml(/** @type {string} */ path) {
  try {
    return parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new Error(`${path}: ${/** @type {Error} */ (e).message}`);
  }
}

/**
 * Drift guard: changed content must come with a new version.
 * @param {string} kind
 * @param {string} id what the message names (lessons pass their file path)
 * @param {number} version
 * @param {string} hash
 * @param {{ version: number, hash?: string } | undefined} previous what the database holds
 */
export function guardVersion(kind, id, version, hash, previous) {
  if (previous && previous.version === version && previous.hash && previous.hash !== hash) {
    const name = kind === 'lesson' ? id : `${kind} ${id}`;
    throw new Error(`${name}: content changed but version still ${version} — bump 'version:' (drift guard)`);
  }
}

// Audio enrichment: deterministic URL from the Hungarian text; the clip must be in
// the audio manifest (run `npm run audio:generate`) or the import fails — no silent
// 404s in lessons. The file itself need not be on this machine.
/** @type {import('./audio-manifest.mjs').Manifest | undefined} */
let manifest;
function withAudio(/** @type {string} */ text, /** @type {string} */ context, /** @type {import('./audio-lib.mjs').VoiceKind} */ kind = 'paired') {
  return requireAudio((manifest ??= loadManifest()), text, kind, context);
}
/** An exercise as it is stored: its clip's address, and which of its texts are Hungarian where the file says so. */
function enrichPayload(/** @type {{ type: string, payload?: any, lang?: object }} */ { type, payload: plain, lang }, /** @type {string} */ context) {
  const payload = lang ? { ...plain, lang } : plain;
  if (type === 'card_flip') return { ...payload, audioUrl: withAudio(payload.front, context) };
  if (type === 'listening') return { ...payload, audioUrl: withAudio(payload.audioText, context) };
  if (type === 'speaking') return { ...payload, audioUrl: withAudio(payload.promptText, context) };
  return payload;
}

/** A teaching block as it is stored: an example and the audio columns of a table get their clips' addresses. */
function enrichBlock(/** @type {{ type: string, payload: any, lang?: string[] }} */ { type, payload: plain, lang }, /** @type {string} */ context) {
  const payload = lang ? { ...plain, lang } : plain;
  if (type === 'example' && payload.hungarian) return { ...payload, audioUrl: withAudio(payload.hungarian, context) };
  if (type === 'table' && payload.audioColumns) {
    const audio = payload.rows.map((/** @type {string[]} */ row) =>
      row.map((/** @type {string} */ cell, /** @type {number} */ c) => (payload.audioColumns.includes(c) ? withAudio(cell, context) : null))
    );
    return { ...payload, audio };
  }
  return payload;
}

/** The Hungarian of these blocks that needs audio: what `enrichBlock` asks the manifest for. */
function blockAudio(/** @type {{ type: string, payload: any }[]} */ blocks) {
  return blocks.flatMap(({ type, payload }) => {
    if (type === 'example' && payload.hungarian) return [payload.hungarian];
    if (type !== 'table') return [];
    return payload.rows.flatMap((/** @type {string[]} */ row) => (payload.audioColumns ?? []).map((/** @type {number} */ c) => row[c]));
  });
}

const TIERS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** The skill tags of content/skills.yaml. */
export function loadSkills(/** @type {string} */ contentDir) {
  const file = join(contentDir, 'skills.yaml');
  if (!existsSync(file)) return [];
  const skills = skillsSchema.parse(loadYaml(file));
  const ids = new Set(skills.map((s) => s.id));
  if (ids.size !== skills.length) throw new Error(`${file}: duplicate skill id`);
  return skills;
}

/** Replaces the tags of these exercises, in two statements: one per exercise slows the import too much. */
async function writeTags(
  /** @type {import('pg').PoolClient} */ client,
  /** @type {Map<string, string[]>} */ tagsById
) {
  const rows = [...tagsById].flatMap(([id, tags]) => [...new Set(tags)].map((tag) => ({ id, tag })));
  await client.query('DELETE FROM exercise_tags WHERE exercise_id = ANY($1)', [[...tagsById.keys()]]);
  await client.query('INSERT INTO exercise_tags (exercise_id, tag) SELECT * FROM unnest($1::text[], $2::text[])', [
    rows.map((r) => r.id),
    rows.map((r) => r.tag)
  ]);
}

/**
 * Exercises that have left an owner that was imported: no longer shown, and kept for the answers.
 * @param {import('pg').PoolClient} client
 * @param {'lesson_id' | 'assessment_id' | 'story_id'} column
 * @param {string[]} owners
 * @param {string[]} kept
 */
async function retireExercises(client, column, owners, kept) {
  const { rows } = await client.query(
    `UPDATE exercises SET retired_at = now() WHERE retired_at IS NULL AND ${column} = ANY($1) AND id <> ALL($2) RETURNING ${column} AS owner`,
    [owners, kept]
  );
  return rows.map((r) => /** @type {string} */ (r.owner));
}

/**
 * Works out again who has completed these lessons: their set of exercises changed. The same rule as
 * record-attempt.ts, which otherwise does it only at the learner's next answer.
 * @param {import('pg').PoolClient} client
 * @param {string[]} lessonIds
 */
async function recomputeProgress(client, lessonIds) {
  if (!lessonIds.length) return;
  await client.query(
    `UPDATE lesson_progress lp
     SET status = (CASE WHEN s.done >= s.total THEN 'completed' ELSE 'in_progress' END)::lesson_progress_status, first_accuracy = s.accuracy
     FROM (SELECT p.user_id, e.lesson_id,
                  count(*) FILTER (WHERE e.retired_at IS NULL) AS done,
                  (SELECT count(*) FROM exercises x WHERE x.lesson_id = e.lesson_id AND x.retired_at IS NULL) AS total,
                  avg((p.first_result = 'correct')::int) FILTER (WHERE e.retired_at IS NULL) AS accuracy
           FROM exercise_progress p JOIN exercises e ON e.id = p.exercise_id
           WHERE e.lesson_id = ANY($1)
           GROUP BY p.user_id, e.lesson_id) s
     WHERE lp.user_id = s.user_id AND lp.lesson_id = s.lesson_id`,
    [lessonIds]
  );
}

/**
 * Runs `check` on each of `docs`. Where the site is starting (docker-entrypoint.sh), a refused one is
 * left as it was last imported, or out if it never was, and the site starts. Everywhere else the
 * import fails.
 * @template {{ id: string }} T
 * @param {T[]} docs
 * @param {string} at the address they are published under
 * @param {(doc: T) => unknown} check throws to refuse
 * @returns {Promise<Set<T>>} the refused
 */
async function refusals(docs, at, check) {
  const refused = /** @type {Set<T>} */ (new Set());
  for (const d of docs) {
    try {
      await check(d);
    } catch (e) {
      if (!process.env.KEEP_REFUSED_CONTENT) throw e;
      console.warn(`WARN ${at}/${d.id} was NOT imported; what was published before stays. ${/** @type {Error} */ (e).message}`);
      refused.add(d);
      Object.assign(d, { refused: true }); // its review items stay with what is published
    }
  }
  return refused;
}

/** The import's summary of a type, saying how many were refused. */
const counted = (/** @type {number} */ n, /** @type {string} */ what, /** @type {Set<unknown>} */ refused) =>
  `${n - refused.size} ${what}${refused.size ? `, ${refused.size} REFUSED (see WARN)` : ''}`;

/** @type {ContentType} */
const course = {
  name: 'course',
  reviewKind: 'lesson',
  folders: TIERS,

  discover(contentDir, { includeDrafts }) {
    const modules = [];
    const lessons = [];
    const assessments = [];
    for (const tierDir of readdirSync(contentDir).sort()) {
      const tierPath = join(contentDir, tierDir);
      if (!TIERS.includes(tierDir) || !statSync(tierPath).isDirectory()) continue;
      const assessFile = join(tierPath, '_assessment.yaml');
      try {
        statSync(assessFile);
        const a = assessmentSchema.parse(loadYaml(assessFile));
        if (a.tier !== tierDir) throw new Error(`${assessFile}: tier ${a.tier} != directory ${tierDir}`);
        assessments.push({ ...a, file: assessFile });
      } catch (e) {
        if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'ENOENT') throw e; // missing assessment is fine; bad one is not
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
          if (parsed.data.status === 'draft' && !includeDrafts) continue;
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

    const known = new Set(loadSkills(contentDir).map((s) => s.id));
    const tagged = [
      ...lessons.map((l) => ({ at: l.file, tags: [...(l.defaultSkills ?? []), ...l.exercises.flatMap((ex) => ex.skills ?? [])] })),
      ...assessments.map((a) => ({ at: a.id, tags: a.exercises.flatMap((ex) => ex.skills ?? []) }))
    ];
    for (const { at, tags } of tagged) {
      const bad = tags.find((tag) => !known.has(tag));
      if (bad !== undefined) throw new Error(`${at}: unknown skill tag "${bad}" (see content/skills.yaml)`);
    }

    return { modules, lessons, assessments, exerciseCount: exerciseIds.size };
  },

  async importAll(client, { modules, lessons, assessments, exerciseCount }) {
    /** @type {Map<string, string[]>} */
    const tagsById = new Map();
    // Read before the upserts: what was retired and may be about to come back.
    const { rows: wasRetired } = await client.query(
      'SELECT id, lesson_id FROM exercises WHERE retired_at IS NOT NULL AND lesson_id = ANY($1)',
      [lessons.map((/** @type {{ id: string }} */ l) => l.id)]
    );
    for (const m of modules) {
      await client.query(
        `INSERT INTO modules (id, tier, title, description, position)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id) DO UPDATE SET tier=$2, title=$3, description=$4, position=$5`,
        [m.id, m.tier, m.title, m.description ?? null, m.position]
      );
    }

    for (const l of lessons) {
      // Skill tags change nothing the learner sees, so they stay out of the hash: tagging needs no version bump.
      // `links` are out as well: a new story must not make every lesson that names it a new version.
      const hashed = l.exercises.map((/** @type {{ skills?: string[] }} */ { skills, ...ex }) => ex);
      const hash = contentHash({ blocks: l.blocks, exercises: hashed, srsItems: l.srsItems });
      const existing = await client.query(
        'SELECT content_version, provenance FROM lessons WHERE id=$1',
        [l.id]
      );
      const row = existing.rows[0];
      guardVersion(
        'lesson', l.file, l.version, hash,
        row && { version: row.content_version, hash: row.provenance?.contentHash }
      );
      const provenance = { ...l.provenance, contentHash: hash };
      await client.query(
        `INSERT INTO lessons (id, module_id, position, title, objectives, prerequisites, skill_tags,
                              status, content_version, sources, provenance, estimated_minutes, links)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (id) DO UPDATE SET module_id=$2, position=$3, title=$4, objectives=$5,
           prerequisites=$6, skill_tags=$7, status=$8, content_version=$9, sources=$10,
           provenance=$11, estimated_minutes=$12, links=$13`,
        [
          l.id, l.moduleId, l.position, l.title,
          JSON.stringify(l.objectives), JSON.stringify(l.prerequisites), JSON.stringify(l.skills),
          l.status, l.version, JSON.stringify(l.sources), JSON.stringify(provenance),
          l.minutes ?? null, JSON.stringify(l.links)
        ]
      );

      // Blocks are positional: replace wholesale for this lesson.
      await client.query('DELETE FROM content_blocks WHERE lesson_id=$1', [l.id]);
      for (let i = 0; i < l.blocks.length; i++) {
        const payload = enrichBlock(l.blocks[i], `${l.file} block ${i}`);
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
           ON CONFLICT (id) DO UPDATE SET kind=$2, payload=$3,
             -- A new front text is another word: the app links it again when it starts.
             entry_id = CASE WHEN srs_items.payload->>'front' = $3::jsonb->>'front' THEN srs_items.entry_id END`,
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
             payload_schema_version=$5, payload=$6, content_version=$7, retired_at=NULL`,
          [globalId, l.id, i, ex.type, PAYLOAD_SCHEMA_VERSION, JSON.stringify(enrichPayload(ex, `${l.file} ${ex.id}`)), l.version]
        );
        tagsById.set(globalId, ex.skills ?? l.defaultSkills ?? []);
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
             payload_schema_version=$5, payload=$6, content_version=$7, retired_at=NULL`,
          [globalId, a.id, i, ex.type, PAYLOAD_SCHEMA_VERSION, JSON.stringify(enrichPayload(ex, `assessment ${a.id} ${ex.id}`)), a.version]
        );
        tagsById.set(globalId, ex.skills ?? []);
      }
    }

    await writeTags(client, tagsById);
    const left = await retireExercises(client, 'lesson_id', lessons.map((/** @type {{ id: string }} */ l) => l.id), [...tagsById.keys()]);
    const back = wasRetired.filter((r) => tagsById.has(r.id)).map((r) => r.lesson_id);
    await recomputeProgress(client, [...new Set([...left, ...back])]);
    await retireExercises(client, 'assessment_id', assessments.map((/** @type {{ id: string }} */ a) => a.id), [...tagsById.keys()]);

    // Orphan check: DB rows whose IDs vanished from the repo (warn, never delete).
    const repoLessonIds = lessons.map((/** @type {{ id: string }} */ l) => l.id);
    const orphans = await client.query(
      repoLessonIds.length > 0
        ? { text: 'SELECT id FROM lessons WHERE NOT (id = ANY($1))', values: [repoLessonIds] }
        : { text: 'SELECT id FROM lessons', values: [] }
    );
    for (const row of orphans.rows) console.warn(`WARN orphan lesson in DB not in repo: ${row.id}`);

    return `${modules.length} modules, ${lessons.length} lessons, ${exerciseCount} exercises, ${assessments.length} assessments`;
  },

  audioStrings({ lessons, assessments }) {
    /** @type {string[]} */
    const texts = [];
    for (const doc of [...assessments, ...lessons]) {
      texts.push(...blockAudio(doc.blocks ?? []));
      for (const s of doc.srsItems ?? []) {
        // Only vocab fronts are Hungarian; grammar fronts are English prompts.
        if (s.id?.startsWith('vocab:') && s.payload?.front) texts.push(s.payload.front);
      }
      for (const ex of doc.exercises ?? []) {
        if (ex.type === 'card_flip' && ex.payload?.front) texts.push(ex.payload.front);
        if (ex.type === 'listening' && ex.payload?.audioText) texts.push(ex.payload.audioText);
        if (ex.type === 'speaking' && ex.payload?.promptText) texts.push(ex.payload.promptText);
      }
    }
    return texts.map((text) => ({ text, voices: 'paired' }));
  },

  hungarianStrings({ lessons, assessments }) {
    return [...assessments, ...lessons].flatMap((doc) => {
      const c = collector(doc.file);
      c.mark(doc.hungarianInEnglish);
      c.en(doc.title, 'title');
      c.en(doc.description, 'description');
      (doc.objectives ?? []).forEach((/** @type {string} */ o, /** @type {number} */ i) => c.en(o, `objectives[${i}]`));
      (doc.blocks ?? []).forEach((/** @type {any} */ b, /** @type {number} */ i) => blockStrings(c, b, `blocks[${i}]`));
      for (const ex of doc.exercises ?? []) exerciseStrings(c, ex, `exercises[${ex.id}]`);
      c.unmet();
      // The review cards are not on the lesson page: queued, but not part of its label.
      const cards = collector(doc.file);
      for (const s of doc.srsItems ?? []) srsStrings(cards, s, `srsItems[${s.id}]`);
      return [...c.list, ...cards.list.map((s) => ({ ...s, offPage: /** @type {true} */ (true) }))];
    });
  },

  items({ lessons, assessments }) {
    return [...assessments, ...lessons].flatMap(({ file, blocks = [], srsItems = [], exercises }) => [
      ...blocks.map((/** @type {any} */ b, /** @type {number} */ i) => ({ file, at: `blocks[${i}]`, type: b.type, payload: b.payload })),
      ...srsItems.map((/** @type {any} */ s) => ({ file, at: `srsItems[${s.id}]`, type: 'srs', id: s.id, payload: s.payload })),
      ...exercises.map((/** @type {any} */ e) => ({ file, at: `exercises[${e.id}]`, type: e.type, payload: e.payload }))
    ]);
  }
};

const examParts = (/** @type {any} */ section) => section.parts ?? [];

/** A paper's sections that name questions of the exam topics (`fromBank`), with those questions in them. */
function fillFromBank(/** @type {string} */ contentDir, /** @type {string} */ file, /** @type {any} */ paper) {
  if (!paper?.sections?.some?.((/** @type {any} */ s) => s.fromBank)) return paper;
  const both = paper.sections.find((/** @type {any} */ s) => s.fromBank && s.parts);
  if (both) throw new Error(`${file}: section ${both.id} has both fromBank and parts`);
  const topics = cultural.discover(contentDir, { includeDrafts: true }).filter((/** @type {any} */ t) => t.exam === paper.exam);
  const find = (/** @type {string} */ id) => {
    const topic = topics.find((/** @type {any} */ t) => t.questions.some((/** @type {any} */ q) => q.id === id));
    if (!topic) throw new Error(`${file}: no question ${id} in content/${paper.exam}`);
    if (topic.status === 'draft' && paper.status !== 'draft') throw new Error(`${file}: ${id} is from a draft topic`);
    return topic.questions.find((/** @type {any} */ q) => q.id === id);
  };
  return { ...paper, sections: paper.sections.map((/** @type {any} */ s) => (s.fromBank ? { ...s, parts: [{ items: s.fromBank.map(find) }] } : s)) };
}

/** @type {ContentType} */
const exams = {
  name: 'exams',
  folders: ['exams'],

  discover(contentDir, { includeDrafts }) {
    const root = join(contentDir, 'exams');
    const papers = /** @type {any[]} */ ([]);
    if (!existsSync(root)) return papers;
    const ids = new Set();
    for (const dir of readdirSync(root).sort()) {
      const dirPath = join(root, dir);
      if (!statSync(dirPath).isDirectory()) continue;
      for (const f of readdirSync(dirPath).sort()) {
        if (!f.endsWith('.yaml')) continue;
        const file = join(dirPath, f);
        const parsed = examSchema.safeParse(fillFromBank(contentDir, file, loadYaml(file)));
        if (!parsed.success) {
          throw new Error(`${file}:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
        }
        const paper = parsed.data;
        if (paper.exam !== dir) throw new Error(`${file}: exam ${paper.exam} != directory ${dir}`);
        if (ids.has(paper.id)) throw new Error(`${file}: duplicate exam id ${paper.id}`);
        ids.add(paper.id);
        if (paper.status === 'draft' && !includeDrafts) continue;
        for (const section of paper.sections) {
          for (const stage of section.kind === 'speaking' ? section.stages : []) {
            for (const picture of stage.images ?? []) requireIllustration(loadImageManifest(), picture, `${file} ${section.id}`);
          }
        }
        papers.push({ ...paper, file });
      }
    }
    return papers;
  },

  async importAll(client, papers) {
    for (const p of papers) {
      const hash = contentHash({ passRule: p.passRule, sections: p.sections });
      const row = (await client.query('SELECT content_version, content_hash FROM exams WHERE id=$1', [p.id])).rows[0];
      guardVersion('exam', p.id, p.version, hash, row && { version: row.content_version, hash: row.content_hash });
      await client.query(
        `INSERT INTO exams (id, exam, level, title, description, status, content_version, content_hash, pass_rules)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO UPDATE SET exam=$2, level=$3, title=$4, description=$5, status=$6,
           content_version=$7, content_hash=$8, pass_rules=$9`,
        [p.id, p.exam, p.level ?? null, p.title, p.description ?? null, p.status, p.version, hash, JSON.stringify(p.passRule)]
      );
      await client.query('DELETE FROM exam_sections WHERE exam_id=$1', [p.id]);
      for (let i = 0; i < p.sections.length; i++) {
        const { id, kind, title, minutes, points, fromBank: _, ...payload } = p.sections[i];
        if (kind === 'listening') {
          payload.parts = payload.parts.map((/** @type {{ audioText: string, dialogue?: true }} */ part) => ({
            ...part,
            audioUrl: withAudio(part.audioText, `${p.file} ${id}`, part.dialogue && 'dialogue')
          }));
        }
        await client.query(
          'INSERT INTO exam_sections (exam_id, id, position, kind, title, minutes, points, payload) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          [p.id, id, i, kind, title, minutes, points, JSON.stringify(payload)]
        );
      }
    }
    return `${papers.length} exams`;
  },

  audioStrings(papers) {
    return papers.flatMap((/** @type {any} */ p) =>
      p.sections.flatMap((/** @type {any} */ s) =>
        examParts(s).flatMap((/** @type {any} */ part) => (part.audioText ? [{ text: part.audioText, voices: part.dialogue ? 'dialogue' : 'paired' }] : []))
      )
    );
  },

  hungarianStrings(papers) {
    return papers.flatMap((/** @type {any} */ p) => {
      const c = collector(p.file);
      c.en(p.title, 'title');
      c.en(p.description, 'description');
      for (const s of p.sections) {
        if (s.fromBank) continue; // read with its topic
        examParts(s).forEach((/** @type {any} */ part, /** @type {number} */ n) => {
          // The questions are about the text: their English belongs to it.
          c.unit(() => {
            c.hu(part.text, `${s.id}.parts[${n}].text`, 'teaching');
            c.hu(part.audioText, `${s.id}.parts[${n}].audioText`);
            for (const item of part.items) exerciseStrings(c, item, `${s.id}[${item.id}]`);
          }, { deep: true });
        });
        for (const t of s.tasks ?? []) c.unit(() => {
          const at = `${s.id}[${t.id}]`;
          c.en(t.task, `${at}.task`);
          c.hu(t.prompt.hu, `${at}.prompt.hu`, 'teaching');
          c.en(t.prompt.en, `${at}.prompt.en`);
          for (const [i, point] of t.points.entries()) {
            c.hu(point.hu, `${at}.points[${i}].hu`, 'teaching');
            c.en(point.en, `${at}.points[${i}].en`);
          }
          c.hu(t.model, `${at}.model`, 'teaching');
        });
        for (const stage of s.stages ?? []) c.unit(() => {
          for (const text of stage.prompts) c.text(text, stage.lang?.prompt, `${s.id}.stages`);
          for (const text of stage.samples) c.hu(text, `${s.id}.stages.samples`, 'teaching');
          for (const picture of stage.images ?? []) c.en(picture.alt, `${s.id}.stages.images`);
        });
      }
      return c.list;
    });
  },

  items(papers) {
    return papers.flatMap((/** @type {any} */ p) =>
      p.sections.filter((/** @type {any} */ s) => !s.fromBank).flatMap((/** @type {any} */ s) =>
        examParts(s).flatMap((/** @type {any} */ part) =>
          part.items.map((/** @type {any} */ i) => ({ file: p.file, at: `${s.id}[${i.id}]`, type: i.type, payload: i.payload }))
        )
      )
    );
  }
};

/** A topic's word as a review card. The id is known to the app too (src/lib/server/exams/cultural.ts). */
const culturalCard = (/** @type {{ hu: string, en: string }} */ w) => ({ id: `vocab:cultural:${w.hu}`, payload: { front: w.hu, back: w.en } });

/**
 * The topics of the exams with a study track, a folder for each exam. The app reads the files when it is built
 * (src/lib/server/exams/cultural.ts), questions too; only the words' review cards are imported.
 * @type {ContentType}
 */
const cultural = {
  name: 'cultural',
  folders: ['cultural', 'citizenship'],

  discover(contentDir, { includeDrafts }) {
    const found = [];
    const words = new Map(); // of all exams, by the word
    const inExam = new Map(); // the file that has it, by the exam and the word
    const files = this.folders
      .filter((exam) => existsSync(join(contentDir, exam)))
      .flatMap((exam) => readdirSync(join(contentDir, exam)).sort().map((f) => ({ exam, f })));
    for (const { exam, f } of files) {
      if (!f.endsWith('.yaml')) continue;
      const file = join(contentDir, exam, f);
      const parsed = culturalSchema.safeParse(loadYaml(file));
      if (!parsed.success) {
        throw new Error(`${file}:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
      }
      if (`${parsed.data.id}.yaml` !== f) throw new Error(`${file}: the file must be named ${parsed.data.id}.yaml`);
      if (/** @type {readonly string[]} */ (CITIZENSHIP_TOPICS).includes(parsed.data.id) !== (exam === 'citizenship')) throw new Error(`${file}: ${parsed.data.id} is not a topic of this exam`);
      for (const { hu, en } of parsed.data.words) {
        const taken = inExam.get(`${exam}:${hu}`);
        if (taken) throw new Error(`${file}: the word "${hu}" is in ${taken} already`);
        inExam.set(`${exam}:${hu}`, file);
        const other = words.get(hu);
        // The two exams share a word's one card, so they must say the same on its back.
        if (other && other.en !== en) throw new Error(`${file}: the word "${hu}" is "${other.en}" in ${other.file}`);
        if (!other) words.set(hu, { en, file });
      }
      if (parsed.data.status === 'draft' && !includeDrafts) continue;
      found.push({ ...parsed.data, exam, file });
    }
    return found;
  },

  async importAll(client, topics) {
    /** @type {ReturnType<typeof culturalCard>[]} */
    const all = topics.flatMap((/** @type {any} */ t) => t.words.map(culturalCard));
    const cards = [...new Map(all.map((c) => [c.id, c])).values()];
    for (const { id, payload } of cards) {
      await client.query(
        `INSERT INTO srs_items (id, kind, payload) VALUES ($1,'vocab',$2) ON CONFLICT (id) DO UPDATE SET payload=$2`, // the front is in the id, so the link to its dictionary word holds
        [id, JSON.stringify(payload)]
      );
    }
    return `${topics.length} exam topics, ${cards.length} words`;
  },

  audioStrings: () => [],

  hungarianStrings(topics) {
    return topics.flatMap((/** @type {any} */ t) => {
      const c = collector(t.file);
      c.unit(() => {
        c.hu(t.title.hu, 'title.hu', 'teaching');
        c.en(t.title.en, 'title.en');
      });
      for (const w of t.words) srsStrings(c, culturalCard(w), `words[${w.hu}]`);
      for (const q of t.questions) exerciseStrings(c, q, `questions[${q.id}]`);
      return c.list;
    });
  },

  items: (topics) =>
    topics.flatMap((/** @type {any} */ t) => [
      ...t.words.map((/** @type {any} */ w) => ({ file: t.file, at: `words[${w.hu}]`, type: 'srs', ...culturalCard(w) })),
      ...t.questions.map((/** @type {any} */ q) => ({ file: t.file, at: `questions[${q.id}]`, type: q.type, payload: q.payload }))
    ])
};

// content/placement.yaml is not imported: the app reads it when it is built. Listed here so that
// content:qa checks it.
/** @type {ContentType} */
const placement = {
  name: 'placement',
  folders: [],
  discover(contentDir) {
    const file = join(contentDir, 'placement.yaml');
    const items = existsSync(file) ? loadYaml(file).items : [];
    return { file, items: items.map((/** @type {object} */ i) => ({ ...i, file })) };
  },
  async importAll() {
    return 'placement not imported';
  },
  audioStrings: () => [],
  hungarianStrings({ file, items }) {
    const c = collector(file);
    for (const item of items) exerciseStrings(c, item, `items[${item.id}]`);
    return c.list;
  },
  items: ({ file, items }) => items.map((/** @type {any} */ i) => ({ file, at: `items[${i.id}]`, type: i.type, payload: i.payload }))
};

/** @type {ContentType} */
const scenarios = {
  name: 'scenarios',
  folders: ['scenarios'],

  discover(contentDir, { includeDrafts }) {
    const root = join(contentDir, 'scenarios');
    if (!existsSync(root)) return [];
    const found = [];
    for (const f of readdirSync(root).sort()) {
      if (!f.endsWith('.yaml')) continue;
      const file = join(root, f);
      const parsed = scenarioSchema.safeParse(loadYaml(file));
      if (!parsed.success) {
        throw new Error(`${file}:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
      }
      // The file is named after the id, so two files cannot claim one.
      if (`${parsed.data.id}.yaml` !== f) throw new Error(`${file}: the file must be named ${parsed.data.id}.yaml`);
      if (parsed.data.status === 'draft' && !includeDrafts) continue;
      found.push({ ...parsed.data, file });
    }
    return found;
  },

  async importAll(client, docs) {
    for (const s of docs) {
      const { version, status, sources, provenance, file, ...content } = s;
      const hash = contentHash(content);
      const row = (await client.query('SELECT content_version, content_hash FROM scenarios WHERE id=$1', [s.id])).rows[0];
      guardVersion('scenario', s.id, version, hash, row && { version: row.content_version, hash: row.content_hash });
      await client.query(
        `INSERT INTO scenarios (id, title, level, register, setting, ai_role, learner_role, goals, opening,
                                phrases, max_turns, status, content_version, content_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         ON CONFLICT (id) DO UPDATE SET title=$2, level=$3, register=$4, setting=$5, ai_role=$6, learner_role=$7,
           goals=$8, opening=$9, phrases=$10, max_turns=$11, status=$12, content_version=$13, content_hash=$14`,
        [
          s.id, s.title, s.level, s.register, s.setting, s.aiRole, s.learnerRole, JSON.stringify(s.goals),
          JSON.stringify(s.opening), JSON.stringify(s.phrases), s.maxTurns, status, version, hash
        ]
      );
    }
    return `${docs.length} scenarios`;
  },

  // Spoken by ElevenLabs when asked for (server/speech/tts.ts), never pre-generated.
  audioStrings: () => [],

  // For content:qa. Hungarian: the partner's opening line and the hint phrases (`hu`). Everything
  // else is English: title, setting, the two roles, the goals and every `en`.
  hungarianStrings: (docs) =>
    docs.flatMap((/** @type {any} */ s) => {
      const c = collector(s.file);
      for (const key of ['title', 'setting', 'aiRole', 'learnerRole']) c.en(s[key], key);
      s.goals.forEach((/** @type {string} */ g, /** @type {number} */ i) => c.en(g, `goals[${i}]`));
      for (const [at, line] of [['opening', s.opening], ...s.phrases.map((/** @type {any} */ p, /** @type {number} */ i) => [`phrases[${i}]`, p])]) {
        c.unit(() => {
          c.hu(line.hu, `${at}.hu`, 'teaching');
          c.en(line.en, `${at}.en`);
        });
      }
      return c.list;
    }),
  // No exercises or review items.
  items: () => []
};

const hasPairs = (/** @type {{ ask: string }} */ f) => f.ask === 'hear' || f.ask === 'same';

/** A word of a sound pair, with whom to credit if a clip of it is somebody's recording. */
function withCredit(/** @type {{ hu: string }} */ word, /** @type {string} */ context) {
  manifest ??= loadManifest();
  requireAudio(manifest, word.hu, 'every', context);
  const clip = manifest[audioId(word.hu)].files.find((f) => f.voice === 'commons');
  if (!clip) return word;
  const { author, licence, licenceUrl, sourceUrl: url } = clip;
  return { ...word, credit: { author, licence, licenceUrl, url } };
}

/**
 * Every filler of an `ask: form` frame must have one certain spelling for the frame (see `certainForm`).
 * The words of sound pairs must be in the dictionary, as words or as forms.
 * @param {import('pg').PoolClient} client
 * @param {any[]} docs
 */
async function checkForms(client, docs) {
  const { n } = (await client.query('SELECT count(*)::int AS n FROM dict_entries WHERE retired_at IS NULL')).rows[0];
  if (n === 0) {
    if (docs.length) console.warn('WARN the dictionary is empty: the word forms of the drills were not checked.');
    return;
  }
  const full = n > 20_000; // the committed sample has 2,000 words, the real dictionary 47,000
  const errors = [];
  for (const d of docs) {
    for (const f of d.frames) {
      if (hasPairs(f)) {
        const words = [...new Set(f.pairs.flat().map((/** @type {{ hu: string }} */ w) => w.hu))];
        const { rows } = await client.query(
          `SELECT w FROM unnest($1::text[]) w
           WHERE NOT EXISTS (SELECT 1 FROM dict_entries e WHERE e.lemma = w AND e.retired_at IS NULL)
             AND NOT EXISTS (SELECT 1 FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
                             WHERE f.form = w AND NOT f.uncertain AND e.retired_at IS NULL)`,
          [words]
        );
        for (const { w } of rows) {
          const problem = `${d.file} frame ${f.id}: "${w}" is not in the dictionary`;
          if (full) errors.push(problem);
          else console.warn(`WARN ${problem} sample.`);
        }
        continue;
      }
      if (f.ask !== 'form') continue;
      const words = Object.keys(f.fillers);
      const { rows } = await client.query(
        `SELECT e.lemma, e.pos, f.form, f.tags, f.uncertain, f.other_word AS "otherWord" FROM dict_entries e
         LEFT JOIN dict_forms f ON f.entry_id = e.id AND f.tags @> $2::text[]
         WHERE e.lemma = ANY($1) AND e.retired_at IS NULL`,
        [words, f.tags]
      );
      for (const word of words) {
        const mine = rows.filter((r) => r.lemma === word);
        const at = `${d.file} frame ${f.id}: "${word}"`;
        if (mine.length === 0) {
          if (full) errors.push(`${at} is not in the dictionary`);
          else console.warn(`WARN ${at} is not in the dictionary sample, so it was not checked and is not asked.`);
          continue;
        }
        const { problem } = certainForm(mine, f);
        if (problem) errors.push(`${at} ${problem} (asked for: ${f.pos} [${f.tags.join(', ')}])`);
      }
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
}

/** @type {ContentType} */
const drills = {
  name: 'drills',
  folders: ['drills'],

  discover(contentDir, { includeDrafts }) {
    const root = join(contentDir, 'drills');
    const docs = /** @type {any[]} */ ([]);
    if (!existsSync(root)) return docs;
    const skills = new Set(loadSkills(contentDir).map((s) => s.id));
    const ids = new Set();
    for (const f of readdirSync(root).sort()) {
      if (!f.endsWith('.yaml')) continue;
      const file = join(root, f);
      const parsed = drillSchema.safeParse(loadYaml(file), {
        error: (issue) => {
          if (issue.input === undefined) return 'Required';
          if (issue.code === 'invalid_type' && issue.expected === 'string' && Array.isArray(issue.input)) return 'Expected string, received array';
        }
      });
      if (!parsed.success) {
        throw new Error(`${file}:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
      }
      const drill = parsed.data;
      if (ids.has(drill.id)) throw new Error(`${file}: duplicate drill id ${drill.id}`);
      ids.add(drill.id);
      if (!skills.has(drill.skill)) throw new Error(`${file}: unknown skill tag "${drill.skill}" (see content/skills.yaml)`);
      if (drill.status === 'draft' && !includeDrafts) continue;
      docs.push({ ...drill, file });
    }
    return docs;
  },

  async importAll(client, docs) {
    await checkForms(client, docs);
    for (const d of docs) {
      const cards = (await client.query('SELECT id FROM srs_items WHERE id = ANY($1)', [d.srs])).rows.map((r) => r.id);
      const missing = d.srs.find((/** @type {string} */ id) => !cards.includes(id));
      if (missing) throw new Error(`${d.file}: no lesson has the srs item "${missing}"`);
      const hash = contentHash(d.frames);
      const row = (await client.query('SELECT content_version, content_hash FROM drills WHERE id=$1', [d.id])).rows[0];
      guardVersion('drill', d.id, d.version, hash, row && { version: row.content_version, hash: row.content_hash });
      await client.query(
        `INSERT INTO drills (id, title, skill, level, status, srs, content_version, content_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET title=$2, skill=$3, level=$4, status=$5, srs=$6, content_version=$7, content_hash=$8, retired_at=NULL`,
        [d.id, d.title, d.skill, d.level, d.status, JSON.stringify(d.srs), d.version, hash]
      );
      await client.query('DELETE FROM drill_frames WHERE drill_id=$1', [d.id]);
      for (const [i, frame] of d.frames.entries()) {
        // The clip addresses are stored with the frame; the hash above leaves them out.
        const stored =
          frame.ask === 'listen'
            ? {
                ...frame,
                items: frame.items.map((/** @type {{ hu: string, voice: 'n' | 'm' }} */ item) => ({
                  ...item,
                  audio: requireAudio((manifest ??= loadManifest()), item.hu, item.voice === 'm' ? 'male' : 'single', `${d.file} frame ${frame.id}`)
                }))
              }
            : hasPairs(frame)
              ? { ...frame, pairs: frame.pairs.map((/** @type {{ hu: string }[]} */ pair) => pair.map((w) => withCredit(w, `${d.file} frame ${frame.id}`))) }
              : frame;
        await client.query('INSERT INTO drill_frames (drill_id, id, position, frame) VALUES ($1,$2,$3,$4)', [
          d.id, frame.id, i, JSON.stringify(stored)
        ]);
      }
    }
    // Removed, or a draft again. The rows stay: answers point at them.
    const retired = await client.query('UPDATE drills SET retired_at = now() WHERE retired_at IS NULL AND id <> ALL($1) RETURNING id', [
      docs.map((/** @type {{ id: string }} */ d) => d.id)
    ]);
    for (const row of retired.rows) console.warn(`WARN drill retired, as it is no longer in the content: ${row.id}`);
    return `${docs.length} drills`;
  },

  audioStrings: (docs) =>
    docs.flatMap((/** @type {any} */ d) =>
      d.frames.flatMap((/** @type {any} */ f) =>
        f.ask === 'listen'
          ? f.items.map((/** @type {{ hu: string, voice: string }} */ i) => ({ text: i.hu, voices: i.voice === 'm' ? 'male' : 'single' }))
          : hasPairs(f)
            ? f.pairs.flat().map((/** @type {{ hu: string }} */ w) => ({ text: w.hu, voices: 'every' }))
            : []
      )
    ),
  clips: (docs) =>
    docs.flatMap((/** @type {any} */ d) => {
      const words = /** @type {Map<string, Set<string>>} */ (new Map());
      for (const pair of d.frames.filter(hasPairs).flatMap((/** @type {any} */ f) => f.pairs))
        for (const [word, other] of [pair, [...pair].reverse()]) {
          const lines = words.get(word.hu) ?? new Set([word.en]);
          words.set(word.hu, lines.add(`not “${other.hu}” (${other.en})`));
        }
      return [...words].map(([text, lines]) => ({ text, en: [...lines].join('\n'), file: d.file, owner: d.id, level: d.level }));
    }),
  // Parts, not every generated sentence: an inflected form needs the dictionary (the import checks each
  // one, see checkForms) and these hooks have no database. A choice frame's sentence is in the file.
  hungarianStrings(docs) {
    return docs.flatMap((/** @type {any} */ d) => {
      const c = collector(d.file);
      c.en(d.title, 'title');
      for (const f of d.frames) {
        const at = `frames[${f.id}]`;
        if (f.ask === 'listen') {
          c.en(f.why, `${at}.why`);
          for (const [i, item] of f.items.entries())
            c.unit(() => {
              c.hu(item.hu, `${at}.items[${i}].hu`, 'answer');
              c.en(item.en, `${at}.items[${i}].en`);
              c.en(f.why, `${at}.why`);
              // Options in English: the right one says what was heard.
              if (item.options) c.en(item.answer, `${at}.items[${i}].answer`);
            });
        } else if (hasPairs(f)) {
          c.en(f.why, `${at}.why`);
          for (const [i, word] of f.pairs.flat().entries())
            c.unit(() => {
              c.hu(word.hu, `${at}.pairs[${i >> 1}][${i % 2}].hu`);
              c.en(word.en, `${at}.pairs[${i >> 1}][${i % 2}].en`);
              c.en(f.why, `${at}.why`);
            });
        } else
          c.unit(() => {
            c.en(f.en, `${at}.en`);
            c.en(f.why, `${at}.why`);
            if (f.ask === 'form') {
              c.hu(f.hu, `${at}.hu`, 'teaching');
              for (const [word, english] of Object.entries(f.fillers))
                c.unit(() => {
                  c.hu(word, `${at}.fillers`);
                  c.en(english, `${at}.fillers[${word}]`);
                });
            } else if (f.ask === 'order') {
              c.hu(f.answer, `${at}.answer`); // the import checks that the tiles make it
            } else {
              c.hu(filled(f.hu, f.answer), `${at}.hu`, 'answer');
              // `ház___` with the options -ban and -ben: endings, not words.
              if (!attached(f.hu)) c.choices(f.options, 'hu', `${at}.options`, (i) => f.options[i] === f.answer);
            }
          });
      }
      return c.list;
    });
  },
  // Form frames have no stored answer to check; the schema and the import check them.
  items: (docs) =>
    docs.flatMap((/** @type {any} */ d) =>
      d.frames.flatMap((/** @type {any} */ f) => {
        if (f.ask === 'order') return [{ file: d.file, at: `frames[${f.id}]`, type: 'order', payload: { words: f.words } }];
        // What is picked from options: a choice frame, or a listening item with options.
        const picks = f.ask === 'choice' ? [{ ...f, at: `frames[${f.id}]`, options: f.options.map((/** @type {string} */ o) => fillSlot(f.hu, o)), answer: fillSlot(f.hu, f.answer) }] : (f.ask === 'listen' ? f.items : []);
        return picks
          .filter((/** @type {any} */ p) => p.options)
          .map((/** @type {any} */ p) => ({
            file: d.file,
            at: p.at ?? `frames[${f.id}] "${p.hu}"`,
            type: 'mcq',
            payload: { prompt: p.hu, options: p.options, correctIndex: p.options.indexOf(p.answer) }
          }));
      })
    )
};

/** @type {ContentType} */
const stories = {
  name: 'stories',
  reviewKind: 'story',
  folders: ['stories'],

  discover(contentDir, { includeDrafts }) {
    const root = join(contentDir, 'stories');
    const found = /** @type {any[]} */ ([]);
    if (!existsSync(root)) return found;
    const known = new Set(loadSkills(contentDir).map((s) => s.id));
    const ids = new Set();
    for (const dir of readdirSync(root).sort()) {
      const dirPath = join(root, dir);
      // `_series/` and other `_` folders are notes for authors.
      if (dir.startsWith('_') || !statSync(dirPath).isDirectory()) continue;
      if (!STORY_LEVELS.some((l) => l === dir)) throw new Error(`${dirPath}: not a story level (${STORY_LEVELS.join(', ')})`);
      for (const f of readdirSync(dirPath).sort()) {
        if (!f.endsWith('.yaml')) continue;
        const file = join(dirPath, f);
        const story = readStory(file);
        if (story.level !== dir) throw new Error(`${file}: level ${story.level} != directory ${dir}`);
        if (ids.has(story.id)) throw new Error(`${file}: duplicate story id ${story.id}`);
        ids.add(story.id);
        const bad = (story.questions ?? []).flatMap((q) => q.skills ?? []).find((tag) => !known.has(tag));
        if (bad !== undefined) throw new Error(`${file}: unknown skill tag "${bad}" (see content/skills.yaml)`);
        if (story.status === 'draft' && !includeDrafts) continue;
        found.push({ ...story, file });
      }
    }
    return found;
  },

  async importAll(client, docs) {
    const dictionary = (await client.query('SELECT 1 FROM dict_entries LIMIT 1')).rows.length > 0;
    if (docs.length && !dictionary) {
      console.warn('WARN the dictionary is empty: story_lemmas was not filled. Run dict:import, then import the content again.');
    }
    /** @type {Map<string, string[]>} */
    const tagsById = new Map();
    const { requirePass } = await import('./story-pass.mjs'); // it needs this module
    const cards = new Map();
    const refused = await refusals(docs, '/read', async (/** @type {any} */ s) => {
      requirePass(s);
      cards.set(s, await phraseCards(client, s));
    });
    for (const s of docs) {
      if (refused.has(s)) continue;
      const questions = s.questions ?? [];
      // Everything a learner sees. Skill tags and language marks stay out.
      const hash = contentHash({
        title: s.title, titleEn: s.titleEn, level: s.level, illustration: s.illustration, newWords: s.newWords,
        newGrammar: s.newGrammar, sentences: s.sentences, notes: s.notes?.length ? s.notes : undefined,
        phrases: s.phrases?.map((/** @type {{ hu: string, en: string }} */ { hu, en }) => ({ hu, en })),
        questions: questions.map((/** @type {{ skills?: string[], lang: object }} */ { skills, lang, ...q }) => q)
      });
      const row = (await client.query('SELECT content_version, provenance FROM stories WHERE id=$1', [s.id])).rows[0];
      guardVersion('story', s.id, s.version, hash, row && { version: row.content_version, hash: row.provenance?.contentHash });
      if (s.illustration) requireIllustration(loadImageManifest(), s.illustration, s.file);
      const sentences = s.sentences.map((/** @type {import('../src/lib/engine/story').StorySentence} */ x) => {
        if (x.image) requireIllustration(loadImageManifest(), x.image, `${s.file} ${x.id}`);
        return { ...x, image: x.image && { file: x.image.file, alt: x.image.alt }, audioUrl: withAudio(x.hu, `${s.file} ${x.id}`, voicesOf(s, x)) };
      });

      await client.query(
        `INSERT INTO stories (id, title, title_en, level, series, position, status, content_version, minutes,
                              illustration, new_words, phrases, provenance, exam_topic, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (id) DO UPDATE SET title=$2, title_en=$3, level=$4, series=$5, position=$6, status=$7,
           content_version=$8, minutes=$9, illustration=$10, new_words=$11, phrases=$12, provenance=$13, exam_topic=$14, notes=$15, retired_at=NULL`,
        [
          s.id, s.title, s.titleEn, s.level, s.series, s.position, s.status, s.version, s.minutes,
          s.illustration ? JSON.stringify(s.illustration) : null, JSON.stringify(s.newWords), JSON.stringify(s.phrases ?? []),
          JSON.stringify({ ...s.provenance, contentHash: hash }), s.examTopic ?? null, JSON.stringify(s.notes ?? [])
        ]
      );
      await client.query('DELETE FROM story_sentences WHERE story_id=$1', [s.id]);
      await client.query(
        `INSERT INTO story_sentences (story_id, position, sid, hu, en, speaker, tokens, audio_url, image, paragraph)
         SELECT $1, ordinality - 1, x->>'id', x->>'hu', x->>'en', x->>'speaker', x->'tokens', x->>'audioUrl', x->'image', coalesce((x->>'paragraph')::boolean, false)
         FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS t(x, ordinality)`,
        [s.id, JSON.stringify(sentences)]
      );

      // A question that left the file keeps its row, with the old content_version: answers refer to it.
      for (const [i, q] of questions.entries()) {
        const id = `${s.id}:${q.id}`; // no id has a colon in it, so two stories cannot make the same one
        const { rowCount } = await client.query(
          `INSERT INTO exercises (id, story_id, position, type, payload_schema_version, payload, content_version)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (id) DO UPDATE SET position=$3, type=$4,
             payload_schema_version=$5, payload=$6, content_version=$7, retired_at=NULL WHERE exercises.story_id=$2`,
          [id, s.id, i, q.type, PAYLOAD_SCHEMA_VERSION, JSON.stringify(enrichPayload(q, `${s.file} ${q.id}`)), s.version]
        );
        // Learners' answers hang on the exercise, so it never changes hands.
        if (!rowCount) throw new Error(`${s.file}: the exercise ${id} exists and is not this story's`);
        tagsById.set(id, q.skills ?? []);
      }
      for (const { id, payload } of cards.get(s)) {
        await client.query("INSERT INTO srs_items (id, kind, payload) VALUES ($1,'phrase',$2) ON CONFLICT (id) DO UPDATE SET payload=$2", [
          id,
          JSON.stringify(payload)
        ]);
      }
      if (dictionary) await writeStoryLemmas(client, s);
    }
    await writeTags(client, tagsById);
    await retireExercises(client, 'story_id', docs.filter((/** @type {any} */ s) => !refused.has(s)).map((/** @type {{ id: string }} */ s) => s.id), [...tagsById.keys()]);

    // Removed, or a draft again. The rows stay: learners' progress and answers point at them. A refused
    // story is still in the content, so what was published of it stays.
    const retired = await client.query('UPDATE stories SET retired_at = now() WHERE retired_at IS NULL AND id <> ALL($1) RETURNING id', [
      docs.map((/** @type {{ id: string }} */ s) => s.id)
    ]);
    for (const row of retired.rows) console.warn(`WARN story retired, as it is no longer in the content: ${row.id}`);
    await retireExercises(client, 'story_id', retired.rows.map((r) => r.id), []);
    return counted(docs.length, 'stories', refused);
  },

  audioStrings(docs) {
    return docs.flatMap((/** @type {any} */ s) =>
      [...s.sentences, ...(s.phrases ?? []).filter((/** @type {{ hu: string }} */ p) => !sentenceSaying(s, p.hu))].map(
        (/** @type {{ hu: string, speaker?: 'a' | 'b' | null }} */ x) => ({ text: x.hu, voices: voicesOf(s, x) })
      )
    );
  },

  hungarianStrings(docs) {
    return docs.flatMap((/** @type {any} */ s) => {
      const c = collector(s.file);
      c.unit(() => {
        c.hu(s.title, 'title', 'teaching');
        c.en(s.titleEn, 'titleEn');
        c.en(s.illustration?.alt, 'illustration.alt');
      });
      s.newWords.forEach((/** @type {string} */ w, /** @type {number} */ i) => c.hu(w, `newWords[${i}]`, 'teaching'));
      for (const x of s.sentences) {
        c.unit(() => {
          c.hu(x.hu, `sentences[${x.id}].hu`, 'teaching');
          c.en(x.en, `sentences[${x.id}].en`);
          c.en(x.image?.alt, `sentences[${x.id}].image.alt`);
          // What a tap on a word shows.
          for (const t of x.tokens) {
            for (const shown of [t.t, t.lemma, ...(t.parts ?? [])]) c.beside(shown);
            c.en(t.g, `sentences[${x.id}].tokens`);
          }
        });
      }
      for (const field of ['phrases', 'notes']) {
        for (const [i, pair] of (s[field] ?? []).entries()) {
          c.unit(() => {
            c.hu(pair.hu, `${field}[${i}].hu`, 'teaching');
            c.en(pair.en, `${field}[${i}].en`);
          });
        }
      }
      for (const q of s.questions ?? []) exerciseStrings(c, q, `questions[${q.id}]`);
      return c.list;
    });
  },

  items(docs) {
    return docs.flatMap((/** @type {any} */ s) =>
      (s.questions ?? []).map((/** @type {any} */ q) => ({ file: s.file, at: `questions[${q.id}]`, type: q.type, payload: q.payload }))
    );
  }
};

/**
 * How often each dictionary word occurs in the story: the highest-ranked word with the lemma's
 * spelling, of the token's part of speech if it names one.
 */
async function writeStoryLemmas(/** @type {import('pg').PoolClient} */ client, /** @type {any} */ story) {
  const used = story.sentences
    .flatMap((/** @type {any} */ x) => x.tokens)
    .filter((/** @type {any} */ w) => w.lemma && !w.name && !w.sound)
    .map((/** @type {any} */ w) => ({ lemma: w.pos === 'prefix' ? `${w.lemma.replace(/-$/, '')}-` : w.lemma, pos: w.pos ?? null }));
  await client.query('DELETE FROM story_lemmas WHERE story_id=$1', [story.id]);
  const { rows } = await client.query(
    `WITH used AS (SELECT lemma, pos, count(*)::int AS n FROM jsonb_to_recordset($2) AS u(lemma text, pos text) GROUP BY 1, 2),
     matched AS (
       SELECT u.lemma, u.n, (SELECT e.id FROM dict_entries e
         WHERE e.lemma = u.lemma AND (u.pos IS NULL OR e.pos = u.pos) AND e.retired_at IS NULL
         ORDER BY e.freq_rank NULLS LAST, e.id LIMIT 1) AS entry_id
       FROM used u),
     written AS (
       INSERT INTO story_lemmas (story_id, entry_id, occurrences)
       SELECT $1, entry_id, sum(n) FROM matched WHERE entry_id IS NOT NULL GROUP BY entry_id)
     SELECT DISTINCT lemma FROM matched WHERE entry_id IS NULL ORDER BY lemma`,
    [story.id, JSON.stringify(used)]
  );
  if (rows.length) console.warn(`WARN ${story.id}: not in the dictionary, so not in story_lemmas: ${rows.map((r) => r.lemma).join(', ')}`);
}

/**
 * Whether the clip of a sentence also says the phrase: the same text, whole words, with the punctuation
 * inside it. `100 helyen` (in 100 places) is not in `a 100. helyen` (in 100th place), nor `5 óra` in
 * `2,5 óra`, and a question is only in a question. When in doubt, no: the phrase then needs its own clip.
 */
function says(/** @type {string} */ sentence, /** @type {string} */ phrase) {
  const words = phrase.toLowerCase().replace(/^[\s"'…\p{Pi}\p{Pf}\p{Ps}]+|[\s"'….,;:!?\p{Pi}\p{Pf}\p{Pe}]+$/gu, '');
  if (!words || /\d$/.test(words)) return false; // `100` is read otherwise before a point
  const literal = words.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
  const after = /\?[^\p{L}\p{N}]*$/u.test(phrase) ? '(?=\\?)' : '(?![\\p{L}\\p{N}-]|\\?)';
  return new RegExp(`(?<![\\p{L}\\p{N}–−-]|\\d[.,:\\s](?=\\d))${literal}${after}`, 'u').test(sentence.toLowerCase());
}
/**
 * The first sentence that says the phrase. In a real-life dialogue it decides the speaker, so there a line that is
 * the phrase, word for word, goes before one that only contains it, and may end in a digit.
 * @returns {import('../src/lib/engine/story').StorySentence | undefined}
 */
const sentenceSaying = (/** @type {any} */ story, /** @type {string} */ phrase) =>
  (story.series === 'real-life' && story.sentences.find((/** @type {{ hu: string }} */ x) => x.hu.trim() === phrase.trim())) ||
  story.sentences.find((/** @type {{ hu: string }} */ x) => says(x.hu, phrase));

/**
 * In a real-life dialogue `a` is always the woman and `b` the man; everything else gets both voices, for the learner to choose.
 * @returns {import('./audio-lib.mjs').VoiceKind}
 */
const voicesOf = (/** @type {any} */ story, /** @type {{ speaker?: 'a' | 'b' | null } | undefined} */ sentence) =>
  story.series === 'real-life' && sentence?.speaker ? (sentence.speaker === 'a' ? 'single' : 'male') : 'paired';

/**
 * The review cards of a story's phrases, `phrase:<story id>:<n>`, with the number from the file. Learners
 * hold them, so this throws where a number would put another text on a card. A phrase that left keeps
 * its card. A card plays the phrase's own clip, or else a sentence of the story that says it. A phrase of a
 * real-life dialogue is in the voice of who says it there (`oneVoice`), whatever the learner chose.
 */
async function phraseCards(/** @type {import('pg').PoolClient} */ client, /** @type {any} */ story) {
  const prefix = `phrase:${story.id}:`;
  const { rows: cards } = await client.query(
    "SELECT id, payload->>'front' AS hu, payload->>'back' AS en FROM srs_items WHERE starts_with(id, $1)",
    [prefix]
  );
  /** @type {{ hu: string }[]} */
  const before = (await client.query('SELECT phrases FROM stories WHERE id=$1', [story.id])).rows[0]?.phrases ?? [];
  return (story.phrases ?? []).map((/** @type {import('../src/lib/engine/story').StoryPhrase} */ p) => {
    const id = `${prefix}${p.n}`;
    const refuse = (/** @type {string} */ why) => {
      throw new Error(`${story.file}: phrase ${p.n} "${p.hu}" (${p.en}) of ${story.id}: ${why}`);
    };
    const same = cards.find((c) => c.hu === p.hu);
    if (same && same.id !== id) refuse(`this phrase has the number ${same.id.slice(prefix.length)}: keep it`);
    const card = cards.find((c) => c.id === id);
    if (card && card.hu !== p.hu) {
      const old = `"${card.hu}" (${card.en})`;
      if (!before.some((b) => b.hu === card.hu)) refuse(`the number belongs to ${old}, which was removed: use a new number`);
      if (card.en !== p.en) refuse(`the number belongs to ${old}: use a new number for another phrase, or correct one language at a time`);
    }
    const said = sentenceSaying(story, p.hu);
    const kind = voicesOf(story, said);
    const clip = (/** @type {string} */ hu) => withAudio(hu, `${story.file} phrase ${p.n}`, kind);
    let audioUrl;
    try {
      audioUrl = clip(p.hu);
    } catch (e) {
      if (!said) throw e;
      audioUrl = clip(said.hu);
    }
    return { id, payload: { front: p.hu, back: p.en, audioUrl, ...(kind !== 'paired' && { oneVoice: true }) } };
  });
}

/** One story file, valid on its own. */
export function readStory(/** @type {string} */ file) {
  const parsed = storySchema.safeParse(loadYaml(file));
  if (!parsed.success) {
    throw new Error(`${file}:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  }
  return parsed.data;
}

/** The forms each level may use (content/wordlists/grammar-levels.yaml). */
export function readGrammarLevels(/** @type {string} */ contentDir) {
  const file = join(contentDir, 'wordlists', 'grammar-levels.yaml');
  const parsed = grammarLevelsSchema.safeParse(loadYaml(file));
  if (!parsed.success) {
    throw new Error(`${file}:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  }
  return parsed.data;
}

/**
 * Every cell of a table's `forms` columns must be the one certain form the dictionary has for that
 * word and those tags, as for the drills. A wrong or doubtful form stops the import.
 * @param {import('pg').PoolClient} client
 * @param {any[]} docs
 */
export async function checkTables(client, docs) {
  const { n } = (await client.query('SELECT count(*)::int AS n FROM dict_entries WHERE retired_at IS NULL')).rows[0];
  if (n === 0) {
    if (docs.length) console.warn('WARN the dictionary is empty: the forms in the grammar tables were not checked.');
    return;
  }
  const full = n > 20_000; // the committed sample has 2,000 words, the real dictionary 47,000
  const errors = [];
  for (const d of docs) {
    for (const [i, { type, payload }] of d.blocks.entries()) {
      if (type !== 'table' || !payload.forms) continue;
      const { lemma, pos, columns } = payload.forms;
      const { rows } = await client.query(
        `SELECT e.lemma, e.pos, f.form, f.tags, f.uncertain FROM dict_entries e
         LEFT JOIN dict_forms f ON f.entry_id = e.id
         WHERE e.lemma = ANY($1) AND e.retired_at IS NULL`,
        [payload.rows.map((/** @type {string[]} */ row) => row[lemma])]
      );
      for (const row of payload.rows) {
        const mine = rows.filter((r) => r.lemma === row[lemma]);
        const at = `${d.file} block ${i}: "${row[lemma]}"`;
        if (mine.length === 0) {
          if (full) errors.push(`${at} is not in the dictionary`);
          else console.warn(`WARN ${at} is not in the dictionary sample, so its forms were not checked.`);
          continue;
        }
        for (const [c, tags] of Object.entries(columns)) {
          const { form, problem } = certainForm(mine, { pos, tags });
          const asked = `(${pos} [${tags.join(', ')}])`;
          if (problem) errors.push(`${at} ${problem} ${asked}`);
          else if (form !== row[Number(c)]) errors.push(`${at}: the table says "${row[Number(c)]}", the dictionary "${form}" ${asked}`);
        }
      }
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
}

/**
 * `handTyped` is for what the dictionary cannot check. A bare word that it has as a certain form, or
 * as a word with forms, belongs in a table with `forms`. Phrases and endings (`-ban`) are not looked up.
 * @param {import('pg').PoolClient} client
 * @param {any[]} docs
 */
export async function checkHandTyped(client, docs) {
  const errors = [];
  for (const d of docs) {
    for (const [i, { type, lang, payload }] of d.blocks.entries()) {
      if (type !== 'table' || !payload.handTyped) continue;
      const cells = payload.rows.flatMap((/** @type {string[]} */ row) => row.filter((cell, c) => lang[c] === 'hu' && /^\p{L}+$/u.test(cell)));
      const { rows } = await client.query(
        `SELECT f.form AS word FROM dict_forms f JOIN dict_entries e ON e.id = f.entry_id
           WHERE f.form = ANY($1) AND NOT f.uncertain AND e.retired_at IS NULL
         UNION
         SELECT e.lemma FROM dict_entries e
           WHERE e.lemma = ANY($1) AND e.retired_at IS NULL AND EXISTS (SELECT 1 FROM dict_forms f WHERE f.entry_id = e.id)`,
        [cells]
      );
      if (rows.length)
        errors.push(`${d.file} block ${i}: handTyped is refused, as the dictionary can check ${rows.map((r) => `"${r.word}"`).join(', ')}: use forms`);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
}

/** Raise it when the two checks above become stricter: every page must then be checked again. */
const GRAMMAR_CHECK = 1;

/** What a pass was given for: the tables, and the importer that filled the dictionary they were compared with. */
export function grammarPassHash(/** @type {any} */ page) {
  return contentHash([
    GRAMMAR_CHECK,
    IMPORTER,
    page.blocks.filter((/** @type {any} */ b) => b.type === 'table').map((/** @type {any} */ { lang, payload: p }) => [lang, p.rows, p.forms, p.handTyped])
  ]);
}

/**
 * Throws unless a page that shows its blocks to learners as reviewed has passed `grammar:check` as it
 * is now: at import the dictionary may be the sample, or empty.
 */
export function requireGrammarPass(/** @type {any} */ page) {
  if (page.status === 'draft' || page.retired) return;
  const problem = passProblem(page.file, grammarPassHash(page), "the page's tables or the dictionary importer's revision have changed");
  if (problem) {
    throw new Error(`${page.file}: status ${page.status}, but ${problem}. Run npm run grammar:check and commit ${passFile(page.file)}`);
  }
}

/** @type {ContentType} */
const grammar = {
  name: 'grammar',
  folders: ['grammar'],

  discover(contentDir, { includeDrafts }) {
    const root = join(contentDir, 'grammar');
    const docs = /** @type {any[]} */ ([]);
    if (!existsSync(root)) return docs;
    const skills = new Set(loadSkills(contentDir).map((s) => s.id));
    const all = /** @type {any[]} */ ([]);
    for (const f of readdirSync(root).sort()) {
      if (!f.endsWith('.yaml')) continue;
      const file = join(root, f);
      const parsed = grammarSchema.safeParse(loadYaml(file));
      if (!parsed.success) {
        throw new Error(`${file}:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
      }
      const topic = parsed.data;
      if (`${topic.id}.yaml` !== f) throw new Error(`${file}: the id "${topic.id}" is the page's address and must be the file name`);
      if (!skills.has(topic.skill)) throw new Error(`${file}: unknown skill tag "${topic.skill}" (see content/skills.yaml)`);
      all.push({ ...topic, file });
    }
    // Checked with the drafts in hand: what passes here must also start where drafts are not imported.
    const byId = new Map(all.map((t) => [t.id, t]));
    const live = (/** @type {any} */ t) => t.status !== 'draft' && !t.retired;
    for (const topic of all) {
      for (const [field, id] of [...topic.related.map((/** @type {string} */ id) => ['related', id]), ...(topic.redirect ? [['redirect', topic.redirect]] : [])]) {
        const target = byId.get(id);
        if (!target) throw new Error(`${topic.file}: ${field}: there is no grammar topic "${id}"`);
        const needsPublished = field === 'redirect' || live(topic);
        if (needsPublished && !live(target)) throw new Error(`${topic.file}: ${field}: "${id}" is not a published page (draft or retired)`);
      }
      if (topic.status !== 'draft' || includeDrafts) docs.push(topic);
    }
    return docs;
  },

  async importAll(client, docs) {
    // An address that was published stays: its page is kept, or retired in its file.
    const kept = docs.filter((/** @type {any} */ d) => d.status !== 'draft').map((/** @type {{ id: string }} */ d) => d.id);
    const vanishing = await client.query("SELECT id FROM grammar_topics WHERE status <> 'draft' AND id <> ALL($1) ORDER BY id", [kept]);
    if (vanishing.rows.length)
      throw new Error(
        `published grammar pages would disappear: ${vanishing.rows.map((r) => `/grammar/${r.id}`).join(', ')}. ` +
          'Keep each file under its id and its published status; to take a page down add `retired: true`, and `redirect: <id>` if another page replaces it.'
      );
    const refused = await refusals(docs, '/grammar', async (d) => {
      await checkTables(client, [d]);
      await checkHandTyped(client, [d]);
      requireGrammarPass(d);
    });
    for (const d of docs) {
      if (refused.has(d)) continue;
      const published = d.status !== 'draft';
      const drill = await client.query("SELECT 1 FROM drills WHERE id=$1 AND retired_at IS NULL AND (status <> 'draft' OR NOT $2)", [d.drill, published]);
      // A retired page asks nothing, so it may outlive its drill and lessons.
      if (!d.retired) {
        if (!drill.rowCount) throw new Error(`${d.file}: there is no published drill "${d.drill}"`);
        const found = (await client.query("SELECT id FROM lessons WHERE id = ANY($1) AND (status <> 'draft' OR NOT $2)", [d.lessons, published])).rows.map((r) => r.id);
        const missing = d.lessons.find((/** @type {string} */ id) => !found.includes(id));
        if (missing) throw new Error(`${d.file}: there is no published lesson "${missing}"`);
      }
      const hash = contentHash({ title: d.title, summary: d.summary, level: d.level, blocks: d.blocks });
      const row = (await client.query('SELECT content_version, content_hash FROM grammar_topics WHERE id=$1', [d.id])).rows[0];
      guardVersion('grammar topic', d.id, d.version, hash, row && { version: row.content_version, hash: row.content_hash });
      const blocks = d.blocks.map((/** @type {any} */ b, /** @type {number} */ i) => {
        const payload = enrichBlock(b, `${d.file} block ${i}`);
        return { type: b.type, payload: b.lang ? { ...payload, lang: b.lang } : payload };
      });
      await client.query(
        `INSERT INTO grammar_topics (id, title, summary, level, skill, status, drill_id, lessons, related, blocks, sources, content_version, content_hash, retired, redirect_to)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (id) DO UPDATE SET title=$2, summary=$3, level=$4, skill=$5, status=$6, drill_id=$7, lessons=$8,
           related=$9, blocks=$10, sources=$11, content_version=$12, content_hash=$13, retired=$14, redirect_to=$15`,
        [d.id, d.title, d.summary, d.level, d.skill, d.status, drill.rowCount ? d.drill : null, d.lessons, d.related, JSON.stringify(blocks), JSON.stringify(d.sources),
          d.version, hash, d.retired, d.redirect ?? null]
      );
    }
    // Only drafts can be left over: they were never published.
    await client.query('DELETE FROM grammar_topics WHERE id <> ALL($1)', [docs.map((/** @type {{ id: string }} */ d) => d.id)]);
    return counted(docs.length, 'grammar topics', refused);
  },

  audioStrings: (docs) => docs.flatMap((/** @type {any} */ d) => blockAudio(d.blocks).map((/** @type {string} */ text) => ({ text, voices: 'paired' }))),

  hungarianStrings(docs) {
    return docs.flatMap((/** @type {any} */ d) => {
      const c = collector(d.file);
      c.mark(d.hungarianInEnglish);
      c.en(d.title, 'title');
      c.en(d.summary, 'summary');
      d.blocks.forEach((/** @type {any} */ b, /** @type {number} */ i) => blockStrings(c, b, `blocks[${i}]`));
      c.unmet();
      return c.list;
    });
  },

  items: (docs) =>
    docs.flatMap((/** @type {any} */ { file, blocks }) =>
      blocks.map((/** @type {any} */ b, /** @type {number} */ i) => ({ file, at: `blocks[${i}]`, type: b.type, payload: b.payload }))
    )
};

/** The level word lists. Only checked here: `npm run dict:import` puts them on the dictionary. */
/** @type {ContentType} */
const wordlists = {
  name: 'wordlists',
  // Lists of single dictionary words, some of them kept off the site on purpose: not sentences.
  review: false,
  reviewKind: 'usual',
  folders: ['wordlists'],
  discover(contentDir) {
    const file = join(contentDir, 'wordlists', 'levels.tsv');
    const usual = join(contentDir, 'wordlists', 'usual-forms.tsv');
    if (existsSync(join(contentDir, 'wordlists'))) readGrammarLevels(contentDir);
    return {
      usual: existsSync(usual) ? parseUsual(readFileSync(usual, 'utf8')) : [],
      labelled: readLabelledLists(join(contentDir, 'wordlists')),
      dir: join(contentDir, 'wordlists'),
      themes: readThemes(join(contentDir, 'wordlists', 'themes')),
      levels: existsSync(file) ? parseLevels(readFileSync(file, 'utf8')) : []
    };
  },
  async importAll(_client, { themes, levels }) {
    return `${levels.filter((/** @type {{ level: string | null }} */ r) => r.level).length} levelled words, ${themes.length} theme words checked`;
  },
  audioStrings: () => [],
  // levels.tsv is generated from the dictionary ("do not edit"), so only the hand-written lists are read.
  hungarianStrings({ dir, themes, labelled }) {
    const list = (/** @type {string} */ name, /** @type {Iterable<string>} */ words) => {
      const c = collector(join(dir, name));
      for (const word of words) c.hu(word, word, 'teaching');
      return c.list;
    };
    return [
      ...list('excluded.tsv', labelled.excluded),
      ...list('kept.tsv', labelled.kept),
      ...themes.flatMap((/** @type {{ theme: string, word: string }} */ t) => list(`themes/${t.theme}.txt`, [t.word]))
    ];
  },
  items: () => []
};

/**
 * The writing tasks. They are not imported: the app reads the file when it is built
 * (src/lib/server/writing/prompts.ts), and submissions name a task by its id.
 * @type {ContentType}
 */
const writing = {
  name: 'writing',
  folders: ['writing'],

  discover(contentDir) {
    const file = join(contentDir, 'writing', 'prompts.yaml');
    if (!existsSync(file)) return [];
    const parsed = writingSchema.safeParse(loadYaml(file));
    if (!parsed.success) {
      throw new Error(`${file}:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
    }
    return parsed.data.prompts.map((p) => ({ ...p, file }));
  },

  async importAll(_client, prompts) {
    return `${prompts.length} writing tasks`;
  },

  audioStrings() {
    return [];
  },

  // For `content:qa`. Hungarian: the task text, its points and the model answer, at every level.
  // English: `prompt.en` and the points' `en`, of which only accented words can be Hungarian.
  hungarianStrings(/** @type {any[]} */ prompts) {
    return prompts.flatMap(({ file, id, task, prompt, points, model }) => {
      const c = collector(file);
      const at = `prompts[${id}]`;
      const pair = (/** @type {{ hu: string, en: string }} */ p, /** @type {string} */ place) =>
        c.unit(() => {
          c.hu(p.hu, `${place}.hu`, 'teaching');
          c.en(p.en, `${place}.en`);
        });
      c.unit(() => {
        c.en(task, `${at}.task`); // the kind of text asked for
        pair(prompt, `${at}.prompt`);
      }, { deep: true });
      points.forEach((/** @type {{ hu: string, en: string }} */ p, /** @type {number} */ i) => pair(p, `${at}.points[${i}]`));
      // The model answer has no English of its own: it answers the prompt.
      c.hu(model, `${at}.model`, 'answer', { en: prompt.en });
      return c.list;
    });
  },

  // No exercises, example blocks or srs items: there is no answer key to check.
  items() {
    return [];
  }
};

/** @type {ContentType[]} */
export const contentTypes = [course, cultural, exams, placement, stories, wordlists, drills, scenarios, writing, grammar];

/**
 * Throws on a lesson whose `links` name something that is not there, or, unless the lesson is a draft itself,
 * something that is not published, or a drill of sound pairs. Checked on the files, so it also holds where drafts are not imported.
 * @param {{ file: string, status: string, links: Record<string, string[]> }[]} lessons
 * @param {Record<string, { id: string, status: string, retired?: boolean, frames?: { ask: string }[] }[]>} docs what each content type found, by its name
 */
export function checkLessonLinks(lessons, docs) {
  for (const { file, status, links } of lessons) {
    for (const [kind, ids] of Object.entries(links)) {
      for (const id of ids) {
        const target = docs[kind].find((d) => d.id === id);
        if (!target) throw new Error(`${file}: links.${kind}: there is no "${id}"`);
        if (status !== 'draft' && (target.status === 'draft' || target.retired))
          throw new Error(`${file}: links.${kind}: "${id}" is not published (draft or retired)`);
        if (target.frames?.some(hasPairs))
          throw new Error(`${file}: links.${kind}: "${id}" is a drill of sound pairs, closed until native speakers have confirmed its clips`);
      }
    }
  }
}

/** `content:qa` must see every type: one without both hooks stops it. */
export function requireQaHooks(/** @type {Partial<ContentType>} */ type) {
  const missing = ['hungarianStrings', 'items'].filter((hook) => typeof type[/** @type {'items'} */ (hook)] !== 'function');
  if (missing.length)
    throw new Error(
      `content type "${type.name}" has no ${missing.join(' and no ')} hook. Every type in scripts/content-types.mjs needs both ` +
        'hungarianStrings(docs) and items(docs) (`() => []` if it has nothing to check): see docs/content-authoring.md, "Adding a content type".'
    );
}
