// Adds the Wikimedia Commons recordings that the dictionary links for the words of the sound pairs,
// as the voice `commons`, with author, licence and address (docs/licences.md, "Per-item credit").
//   npm run audio:commons -- --bundle <name>     needs ffmpeg, and DATABASE_URL with the full dictionary
// Wikimedia refuses a client that does not say who runs it (https://w.wiki/4wJS): COMMONS_USER_AGENT gives
// a name and a way to reach its owner, as in "my-script/1.0 (someone@example.com)".
// A recording under any other licence than those in ALLOWED is left out. Clips in the manifest are skipped.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { audioId, collectAudio } from './audio-lib.mjs';
import { AUDIO_DIR, BUNDLE_NAME, GIT_BUNDLE, addClip, clipName, hasVoice, loadManifest, saveManifest, sha256File } from './audio-manifest.mjs';
import { postProcess } from './audio-synth.mjs';
import { installFile } from './safe-write.mjs';

const ALLOWED = /^(CC0( 1\.0)?|Public domain|CC BY(-SA)? \d\.\d( [a-z]{2})?)$/i;

const plain = (/** @type {string} */ html) =>
  html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, ' ').trim();

/** The file page's name in an address such as …/transcoded/0/02/Hu-ács.ogg/Hu-ács.ogg.mp3 or …/commons/0/02/Hu-ács.ogg */
export const fileName = (/** @type {string} */ url) => {
  const name = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:transcoded\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?]+)/.exec(url)?.[1];
  return name && decodeURIComponent(name);
};

/**
 * Whom to credit, from the `imageinfo` of the Commons API; or null if it may not be used, or does not say.
 * @param {any} info
 */
export function creditOf(info) {
  const meta = info?.extmetadata ?? {};
  const licence = plain(meta.LicenseShortName?.value ?? '');
  // Lingua Libre lists the speaker and the recorder: the speaker is the author.
  const artist = plain(meta.Artist?.value ?? '');
  const author = /Speaker: (.+?)(?: Recorder:|$)/.exec(artist)?.[1] ?? artist;
  if (!ALLOWED.test(licence) || !author || !info.descriptionurl) return null;
  const licenceUrl = meta.LicenseUrl?.value?.replace(/^http:/, 'https:');
  if (/^CC BY/i.test(licence) && !/^https:\/\/creativecommons\.org\//.test(licenceUrl ?? '')) return null;
  return { author, licence, ...(licenceUrl && { licenceUrl }), sourceUrl: info.descriptionurl };
}

async function get(/** @type {string} */ url) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': process.env.COMMONS_USER_AGENT ?? '' } });
    if (res.ok) return res;
    if (res.status !== 429 || attempt === 5) throw new Error(`Wikimedia ${res.status} for ${url}`);
    await new Promise((r) => setTimeout(r, 1000 * Math.max(Number(res.headers.get('retry-after')) || 0, 15 * attempt)));
  }
}

async function main() {
  const { bundle } = parseArgs({ options: { bundle: { type: 'string' } } }).values;
  if (!bundle || !BUNDLE_NAME.test(bundle) || bundle === GIT_BUNDLE) throw new Error('name the bundle for the new clips: -- --bundle <name>');
  if (!process.env.COMMONS_USER_AGENT) {
    console.error('audio:commons: set COMMONS_USER_AGENT to a client name with a contact address: Wikimedia refuses others (https://w.wiki/4wJS)');
    process.exit(1);
  }
  const manifest = loadManifest();
  const words = collectAudio(process.env.CONTENT_DIR ?? 'content')
    .filter((a) => a.voices === 'every' && !hasVoice(manifest, audioId(a.text), 'commons'))
    .map((a) => a.text);
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const { rows } = await client.query(
    `SELECT DISTINCT ON (lemma) lemma, a.url FROM dict_entries, jsonb_array_elements_text(audio) WITH ORDINALITY a(url, n)
     WHERE lemma = ANY($1) AND retired_at IS NULL AND jsonb_typeof(audio) = 'array' ORDER BY lemma, a.n, id`,
    [words]
  );
  await client.end();

  const work = 'dist-audio/commons';
  mkdirSync(work, { recursive: true });
  let added = 0;
  for (const { lemma, url } of rows) {
    const name = fileName(url);
    if (!name) {
      console.warn(`  left out "${lemma}": not a Commons address`);
      continue;
    }
    const query = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'url|extmetadata', titles: `File:${name}` });
    const page = (await (await get(`https://commons.wikimedia.org/w/api.php?${query}`)).json()).query.pages[0];
    // `missing` is set for a file of Commons when asked elsewhere; what counts is whether there is any information.
    const info = page.imageinfo?.[0];
    const credit = creditOf(info);
    if (!credit) {
      console.warn(`  left out "${lemma}": ${info ? `licence "${info.extmetadata?.LicenseShortName?.value}"` : 'no such file'}`);
      continue;
    }
    const raw = join(work, audioId(lemma));
    writeFileSync(raw, Buffer.from(await (await get(info.url)).arrayBuffer()));
    const done = `${raw}.done.mp3`;
    postProcess(raw, done, lemma);
    installFile(done, AUDIO_DIR, clipName('commons', audioId(lemma)));
    addClip(manifest, { text: lemma, voice: 'commons', bundle, sha256: sha256File(done), source: 'Wikimedia Commons', ...credit });
    saveManifest(manifest);
    rmSync(done);
    rmSync(raw);
    added++;
    console.log(`  + ${lemma}: ${credit.author}, ${credit.licence}`);
    await new Promise((r) => setTimeout(r, 500)); // Wikimedia asks for a gentle pace
  }
  console.log(`${added} recordings added to bundle "${bundle}"; ${words.length - rows.length} words have none in the dictionary.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
