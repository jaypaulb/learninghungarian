// Shared audio-pipeline helpers: string discovery + deterministic URLs.
// Used by generate-audio.mjs (synthesis) and import-content.js (enrichment).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

// Two ElevenLabs voices (eleven_v3), one file per voice under static/audio/<f|m>/.
// The id is voice-independent so the client can swap f<->m in a URL.
export const VOICES = {
  f: { name: 'Vica', id: '6nzWVLaMJ6ggJVvvtJdE' },
  m: { name: 'Miklós', id: 'pR6i7DmuS63EfPdRsvQZ' }
};
export const MODEL = 'eleven_v3';

/** @param {string} text */
export function audioId(text) {
  return createHash('sha1').update(text.trim()).digest('hex').slice(0, 20);
}

/** @param {string} text */
export function audioUrlFor(text) {
  return `/audio/f/${audioId(text)}.mp3`; // default (female) voice; the client swaps to /m/
}

/** Every Hungarian string in the content tree that needs audio. */
/** @param {string} contentDir */
export function collectAudioStrings(contentDir) {
  const texts = new Set();
  /** @param {any} doc */
  const addFromLesson = (doc) => {
    for (const b of doc.blocks ?? []) {
      if (b.type === 'example' && b.payload?.hungarian) texts.add(b.payload.hungarian.trim());
      if (b.type === 'table') for (const row of b.payload.rows) for (const c of b.payload.audioColumns ?? []) texts.add(row[c].trim());
    }
    for (const s of doc.srsItems ?? []) {
      // Only vocab fronts are Hungarian; grammar fronts are English prompts.
      if (s.id?.startsWith('vocab:') && s.payload?.front) texts.add(s.payload.front.trim());
    }
    for (const ex of doc.exercises ?? []) {
      if (ex.type === 'card_flip' && ex.payload?.front) texts.add(ex.payload.front.trim());
      if (ex.type === 'listening' && ex.payload?.audioText) texts.add(ex.payload.audioText.trim());
      if (ex.type === 'speaking' && ex.payload?.promptText) texts.add(ex.payload.promptText.trim());
    }
  };
  for (const tierDir of readdirSync(contentDir).sort()) {
    const tierPath = join(contentDir, tierDir);
    if (!statSync(tierPath).isDirectory()) continue;
    try {
      addFromLesson(parse(readFileSync(join(tierPath, '_assessment.yaml'), 'utf8')));
    } catch (e) {
      if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'ENOENT') throw e;
    }
    for (const modDir of readdirSync(tierPath).sort()) {
      const modPath = join(tierPath, modDir);
      if (!statSync(modPath).isDirectory()) continue;
      for (const f of readdirSync(modPath).sort()) {
        if (!f.endsWith('.yaml') || f === '_module.yaml') continue;
        addFromLesson(parse(readFileSync(join(modPath, f), 'utf8')));
      }
    }
  }
  return [...texts].sort();
}
