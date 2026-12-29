// Fills review_items, the native review queue's sentences, from every content type's
// `hungarianStrings`. A type added later is covered without a change here.
import { createHash } from 'node:crypto';
import { relative } from 'node:path';
import { audioId, audioUrlFor, PAIR_VOICES } from './audio-lib.mjs';
import { usualItem } from './dict/review-usual.mjs';
import { clipUrl } from './clip-url.mjs';
import { hasVoice } from './audio-manifest.mjs';

const LEVEL = /(?:^|\/)([ABC][12])\//;

/** The wording a confirmation belongs to: how the letters are encoded and spaced does not change it. */
export const normalizeWording = (/** @type {string} */ text) => text.normalize('NFC').replace(/\s+/g, ' ').trim();

/** A confirmation is for the Hungarian together with the English shown with it. */
export const wordingHash = (/** @type {string} */ hu, /** @type {string | null} */ en = null) =>
  createHash('sha256')
    .update(en ? `${normalizeWording(hu)}\0${normalizeWording(en)}` : normalizeWording(hu))
    .digest('hex');

/**
 * The documents of a type that say which file they are: `docs` itself, or its lists.
 * @returns {any[]}
 */
const withFiles = (/** @type {any} */ docs) =>
  (Array.isArray(docs) ? docs : Object.values(docs ?? {}).filter(Array.isArray).flat()).filter((d) => d?.file);

/**
 * The queue's rows for one content type. Left out: wrong options (wrong on purpose) and `partial`
 * strings. The owner is the `id` of the document the string's file holds, or the file's own name.
 * @param {import('./content-types.mjs').ContentType} type
 * @param {any} docs
 * @param {{ contentDir: string, manifest: import('./audio-manifest.mjs').Manifest }} options
 */
export function reviewRows(type, docs, { contentDir, manifest }) {
  if (type.reviewKind === 'usual') {
    /** @type {import('./dict/usual.mjs').Usual[]} */
    const choices = docs.usual;
    return choices.filter((row) => row.source === 'frequency').map(usualItem);
  }
  if (type.review === false) return [];
  const byFile = Map.groupBy(withFiles(docs), (d) => d.file);
  const rows = new Map();
  for (const s of type.hungarianStrings(docs)) {
    const hu = normalizeWording(s.shown ?? s.text);
    if (s.kind === 'option' || s.partial || !hu) continue;
    const file = relative(contentDir, s.file);
    const inFile = byFile.get(s.file) ?? [];
    // Several documents in one file: the string's place names the one, as in `prompts[<id>].hu`.
    const doc = inFile.length === 1 ? inFile[0] : inFile.find((d) => s.at.includes(`[${d.id}]`));
    const audio = audioId(hu);
    const voice = ['f', 'n', 'm'].find((v) => hasVoice(manifest, audio, v));
    if (doc?.refused) continue;
    if (doc?.retired) continue; // a page taken down shows nothing to review
    const row = {
      kind: type.reviewKind ?? type.name,
      owner_id: String(doc?.id ?? file.replace(/\.[^./]+$/, '')),
      ref: s.at,
      file,
      level: doc?.level ?? doc?.tier ?? LEVEL.exec(file)?.[1] ?? null,
      hu,
      en: s.en ?? null,
      audio_url: voice ? clipUrl(manifest, audio, voice) : null,
      content_hash: wordingHash(hu, s.en),
      on_page: !s.offPage
    };
    rows.set(JSON.stringify([row.kind, row.owner_id, row.ref, row.content_hash]), row);
  }
  // One row a clip. Its hash is the file's, so a clip made again has to be confirmed again.
  for (const c of type.clips?.(docs) ?? [])
    for (const clip of manifest[audioId(c.text)]?.files ?? []) {
      if (![...PAIR_VOICES, 'commons'].includes(clip.voice)) continue;
      const row = {
        kind: 'audio',
        owner_id: c.owner,
        ref: `${clip.voice}/${c.text}`,
        file: relative(contentDir, c.file),
        level: c.level,
        hu: c.text,
        en: c.en,
        // The address is made from the text and cached for a year: without `v`, an older take could be heard in place of this file.
        audio_url: `${audioUrlFor(c.text, clip.voice)}?v=${clip.sha256.slice(0, 12)}`,
        content_hash: clip.sha256,
        on_page: true
      };
      rows.set(JSON.stringify([row.kind, row.owner_id, row.ref]), row);
    }
  return [...rows.values()];
}

/**
 * Adds the sentences that are new, and marks those the content no longer has. No row is deleted and
 * no wording is changed: a changed sentence is a new row, and nobody has confirmed it.
 * @param {import('pg').PoolClient} client
 * @param {{ type: import('./content-types.mjs').ContentType, docs: any }[]} found
 * @param {{ contentDir: string, manifest: import('./audio-manifest.mjs').Manifest }} options
 */
export async function syncReviewItems(client, found, options) {
  const rows = found.flatMap(({ type, docs }) => reviewRows(type, docs, options));
  // Only the kinds of these types: other rows are not ours to retire.
  const kinds = found.flatMap(({ type }) => [type.reviewKind ?? type.name, ...(type.clips ? ['audio'] : [])]);
  // A document the import refused is still served as it was, so its rows stay as they are.
  const refused = found.flatMap(({ type, docs }) =>
    withFiles(docs).filter((d) => d.refused).map((d) => `${type.reviewKind ?? type.name}/${d.id}`)
  );
  await client.query(
    "UPDATE review_items SET current = false WHERE current AND kind = ANY($1) AND NOT (kind || '/' || owner_id = ANY($2))",
    [kinds, refused]
  );
  await client.query(
    `INSERT INTO review_items (kind, owner_id, ref, file, level, hu, en, audio_url, content_hash, on_page)
     SELECT * FROM jsonb_to_recordset($1::jsonb)
       AS r(kind text, owner_id text, ref text, file text, level text, hu text, en text, audio_url text, content_hash text, on_page boolean)
     ON CONFLICT (kind, owner_id, ref, content_hash)
       DO UPDATE SET current = true, file = excluded.file, level = excluded.level, en = excluded.en, audio_url = excluded.audio_url, on_page = excluded.on_page`,
    [JSON.stringify(rows)]
  );
  const clips = rows.filter((r) => r.kind === 'audio').length;
  const usual = rows.filter((r) => r.kind === 'usual').length;
  return `${rows.length - clips - usual} sentences, ${clips} clips and ${usual} usual forms for review`;
}
