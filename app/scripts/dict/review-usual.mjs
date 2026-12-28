import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { parseUsual, USUAL_FILE } from './usual.mjs';

/** @param {import('./usual.mjs').Usual} row */
export function usualItem({ lemma, pos, tags, forms, rare }) {
  if (forms.length !== 2 || rare.length) throw new Error(`Expected a pair for ${lemma} ${pos} ${tags}`);
  return {
    kind: 'usual', owner_id: lemma, ref: `${pos} · ${tags}`, file: 'wordlists/usual-forms.tsv',
    level: null, hu: `${lemma}\n${forms.join(' → ')}`, en: `${pos} · ${tags}`, audio_url: null, on_page: false,
    content_hash: createHash('sha256').update(JSON.stringify(['usual', lemma, pos, tags, forms])).digest('hex')
  };
}

/** Export a proposal only. The importer's source vocabulary is fixed until the next revision.
 * @param {import('pg').ClientBase} client
 * @param {string} text
 */
export async function proposedUsual(client, text) {
  const { rows } = await client.query(`
    SELECT DISTINCT ON (r.content_hash) r.content_hash, r.id, r.verdict, r.correction
    FROM content_reviews r JOIN review_items i ON i.id = r.item_id
    WHERE i.kind = 'usual' AND i.current AND r.dismissed_at IS NULL
    ORDER BY r.content_hash, r.id DESC`);
  const active = new Map(rows.filter((r) => r.verdict === 'fix').map((r) => [r.content_hash, r]));
  const sources = [];
  const changes = new Map();
  for (const row of parseUsual(text)) {
    if (row.source !== 'frequency') continue;
    const hash = usualItem(row).content_hash;
    const review = active.get(hash);
    if (!review) continue;
    active.delete(hash);
    const { lemma, pos, tags, forms } = row;
    const key = [lemma, pos, tags].join('\t');
    if (review.correction === 'Other order') forms.reverse();
    else if (review.correction !== 'Both equally usual') throw new Error(`Unknown correction in review ${review.id}`);
    sources.push(`# Native review ${review.id}: ${key} — ${review.correction}`);
    changes.set(key, `${key}\t${forms.join(' ')}\t\treview`);
  }
  if (active.size) throw new Error('Review queue and usual-forms.tsv differ. Check the content import before exporting.');
  const lines = text.split('\n').map((line) => changes.get(line.split('\t', 3).join('\t')) ?? line);
  const proposal = [...sources, ...lines].join('\n');
  parseUsual(proposal);
  return proposal;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv[2];
  if (!output || !process.env.DATABASE_URL) throw new Error('Set DATABASE_URL and run npm run dict:review-export -- <new file>');
  const client = new pg.Client(process.env.DATABASE_URL);
  await client.connect();
  try {
    const proposal = await proposedUsual(client, readFileSync(USUAL_FILE, 'utf8'));
    writeFileSync(output, proposal, { flag: 'wx' });
  } finally {
    await client.end();
  }
}
