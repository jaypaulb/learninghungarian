import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { addClip, loadManifest } from '../../../../scripts/audio-manifest.mjs';
import { audioId } from '../../../../scripts/audio-lib.mjs';
import { FIRST_EXAMPLES, link } from '../../../../scripts/dict/build-audio.mjs';
import { coverage } from '../../../../scripts/dict/coverage.mjs';
import { examplesFor } from './examples';
import { wordMedia } from './media';

describe.skipIf(!process.env.DATABASE_URL)('dictionary audio', () => {
  useOwnDatabase('audio');
  let client: pg.Client;
  let word: number, other: number;
  const example = 'Az alma piros.';
  const manifest = {};

  beforeAll(async () => {
    client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    const entry = async (lemma: string) =>
      (
        await client.query(
          `INSERT INTO dict_entries (lemma, lemma_plain, pos, glosses, glosses_text, source_url, level)
           VALUES ($1, $1, 'noun', '["apple"]', 'apple', 'x', 'A1') RETURNING id`,
          [lemma]
        )
      ).rows[0].id as number;
    word = await entry('alma');
    other = await entry('körte');
    for (const [hu, sourceId, certain] of [['Az alma nagyon piros volt.', '1', true], [example, '2', true], ['Alma.', '3', false]] as const) {
      const { rows } = await client.query(
        `INSERT INTO sentences (hu, en, source, source_id, author, licence, licence_url, en_source_id, en_author, en_licence, en_licence_url, level)
         VALUES ($1, 'x', 'tatoeba', $2, 'w', 'CC0 1.0', 'u', '9', 't', 'CC0 1.0', 'u', 'A1') RETURNING id`,
        [hu, sourceId]
      );
      await client.query('INSERT INTO sentence_lemmas VALUES ($1, $2, $3)', [rows[0].id, word, certain]);
    }
    // The word page draws no table for a form the dictionary is unsure of.
    for (const [entryId, form, uncertain] of [[word, 'almát', false], [other, 'körtét', true]] as const) {
      await client.query(
        `INSERT INTO dict_forms (entry_id, form, form_plain, tags, raw_tags, uncertain) VALUES ($1, $2, $2, '{accusative,sg}', '{}', $3)`,
        [entryId, form, uncertain]
      );
    }
    addClip(manifest, { text: 'alma', voice: 'commons', bundle: 'd', sha256: '', source: 'commons', author: 'Jane', licence: 'CC0', sourceUrl: 's' });
    addClip(manifest, { text: example, voice: 'n', bundle: 'd', sha256: '' });
  }, 30_000);
  afterAll(() => client?.end());

  it('links the clips of the manifest, twice over, and reports what is covered', async () => {
    expect(await link(client, manifest)).toEqual({ words: 1, sentences: 1, changed: 1 });
    expect(await link(client, manifest)).toEqual({ words: 1, sentences: 1, changed: 0 });

    // The build picks the sentence that the site shows first.
    const first = (await client.query(FIRST_EXAMPLES)).rows;
    expect(first.map((r) => r.hu)).toEqual([(await examplesFor(word, 1))[0].hu]);

    const media = await wordMedia([word, other]);
    const take = loadManifest()[audioId('alma')].files.find((file) => file.voice === 'commons')!;
    expect(media[word].audio).toEqual({ src: `/audio/commons/${audioId('alma')}.mp3?v=${take.sha256.slice(0, 12)}`, credit: { author: 'Jane', licence: 'CC0', sourceUrl: 's' } });
    expect(media[word].example).toMatchObject({ hu: example, audio: `/audio/n/${audioId(example)}.mp3` });
    expect(media[other]).toBeUndefined();

    const report = await coverage(client);
    expect(report.total).toBe(2);
    expect(report.heard).toEqual({ 'human recording': 1, 'generated voice': 0, 'recording still to download': 0, nothing: 1 });
    expect(Object.fromEntries(report.measures.map((m) => [m.name, m.have]))).toEqual({
      meaning: 2, table: 1, example: 1, 'certain example': 1, 'headword audio': 1, 'example audio': 1
    });
  });

  it('refuses a recording without its author', async () => {
    await expect(
      client.query("INSERT INTO dict_audio (entry_id, audio_id, source, licence, source_url) VALUES ($1, 'commons/x', 'commons', 'CC0', 's')", [other])
    ).rejects.toThrow(/dict_audio_credit/);
  });
});
