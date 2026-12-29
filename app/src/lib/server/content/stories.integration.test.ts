import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { parse, stringify } from 'yaml';
import { recordAttempt } from '#lib/server/progress/record-attempt.ts';
import { findMistake } from '#lib/server/ai/explain.ts';
import { getOrCreateUserByEmail, deleteUserById } from '#lib/server/auth/user-repo.ts';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { GET as offlineVersions } from '../../../routes/api/offline/+server';
import { recordDictation } from '#lib/server/stories/listening.ts';
import { getStory, listStories, saveReading, storyProgress } from '#lib/server/stories/stories.ts';
import { audioId } from '../../../../scripts/audio-lib.mjs';
import { clipUrl } from '../../../../scripts/clip-url.mjs';
import { hasVoice, loadManifest } from '../../../../scripts/audio-manifest.mjs';
import { contentTypes, readStory } from '../../../../scripts/content-types.mjs';
import { recordPass } from '../../../../scripts/pass.mjs';
import { passHash, storyLists } from '../../../../scripts/story-pass.mjs';

const features = vi.hoisted(() => ({ readIsOff: false }));
vi.mock('#lib/features.ts', async (original) => ({
  ...(await original<typeof import('#lib/features.ts')>()),
  isSwitchedOff: (path: string) => path === '/read' && features.readIsOff
}));

/** A line that ends in a digit, in the man's voice only: no real clip is one. */
const HUNDRED = 'Ez 100.';
/** The fixture's first sentence in two parts, which have no real clips. */
const SPLIT = vi.hoisted(() => ['Kérek egy kávét', 'és két almát.']);
vi.mock('../../../../scripts/audio-manifest.mjs', async (original) => {
  const real = await original<typeof import('../../../../scripts/audio-manifest.mjs')>();
  const loadManifest = (...args: Parameters<typeof real.loadManifest>) => {
    const manifest = real.loadManifest(...args);
    real.addClip(manifest, { text: 'Ez 100.', voice: 'm', bundle: 'test', sha256: 'x' });
    for (const text of SPLIT) for (const voice of ['f', 'm']) real.addClip(manifest, { text, voice, bundle: 'test', sha256: 'x' });
    return manifest;
  };
  return { ...real, loadManifest };
});

const manifest = loadManifest();
const audioUrlFor = (text: string, voice = 'f') => clipUrl(manifest, audioId(text), voice);
const type = contentTypes.find((t) => t.name === 'stories')!;

// Requires DATABASE_URL pointing at a running, migrated Postgres.
describe.skipIf(!process.env.DATABASE_URL)('importing a story', () => {
  useOwnDatabase('story_import'); // an import retires every story it does not bring

  let client: pg.Client;
  const ID = 'story-import-test';
  const rows = async (query: string, values: unknown[] = [ID]) => (await client.query(query, values)).rows;

  /** Imports the fixture story under a test id, after a change; without drafts as the live site does. */
  async function load(change: (story: any) => void = () => {}, withLists = false, pass?: 'current' | 'stale', includeDrafts = true) {
    const dir = mkdtempSync(join(tmpdir(), 'story-import-'));
    cpSync('content/skills.yaml', join(dir, 'skills.yaml'));
    if (withLists) cpSync('content/wordlists', join(dir, 'wordlists'), { recursive: true });
    const story = parse(readFileSync('content/stories/A1/smoke-test.yaml', 'utf8'));
    story.id = ID;
    story.newWords = ['kávé'];
    change(story);
    const file = join(dir, `stories/${story.level}/x.yaml`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, stringify(story));
    if (pass) recordPass(file, pass === 'stale' ? 'stale' : passHash(readStory(file), storyLists(dir)));
    return type.importAll(client as unknown as pg.PoolClient, type.discover(dir, { includeDrafts }));
  }
  const clean = async () => {
    // Also the second story of one test, which a killed run leaves behind.
    const ids = [ID, `${ID}-b`];
    await client.query('DELETE FROM exercise_progress WHERE exercise_id IN (SELECT id FROM exercises WHERE story_id = ANY($1))', [ids]);
    await client.query('DELETE FROM exercises WHERE story_id = ANY($1)', [ids]);
    await client.query('DELETE FROM stories WHERE id = ANY($1)', [ids]);
    await client.query("DELETE FROM srs_items WHERE kind = 'phrase' AND split_part(id, ':', 2) = ANY($1)", [ids]);
  };
  afterEach(clean);

  beforeAll(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    await client.query("INSERT INTO dict_entries (lemma, lemma_plain, pos, glosses, glosses_text, source_url) VALUES ('kávé', 'kave', 'noun', '[]', '', 'x')");
  });
  afterAll(async () => {
    await client.end();
    vi.restoreAllMocks();
  });

  it('writes the story, its sentences, questions and dictionary words, and again without a change', async () => {
    for (const _ of [1, 2]) {
      expect(await load()).toBe('1 stories');
      expect(await rows('SELECT title_en, level, status, content_version, new_words, jsonb_array_length(phrases) AS phrases FROM stories WHERE id=$1')).toEqual([
        { title_en: 'A coffee, please', level: 'A1', status: 'draft', content_version: 2, new_words: ['kávé'], phrases: 3 }
      ]);
      const sentences = await rows('SELECT position, sid, hu, tokens, audio_url FROM story_sentences WHERE story_id=$1 ORDER BY position');
      expect(sentences.map((s) => [s.position, s.sid, s.hu, s.tokens.length, s.audio_url])).toEqual([
        [0, 's1', 'Kérek egy kávét és két almát.', 6, audioUrlFor('Kérek egy kávét és két almát.')],
        [1, 's2', 'Ez a kávé nagyon finom!', 5, audioUrlFor('Ez a kávé nagyon finom!')]
      ]);
      expect(await rows('SELECT id, position, type FROM exercises WHERE story_id=$1 ORDER BY position')).toEqual([
        { id: `${ID}:q1`, position: 0, type: 'mcq' },
        { id: `${ID}:q2`, position: 1, type: 'dropdown' },
        { id: `${ID}:q3`, position: 2, type: 'fill_blank' }
      ]);
      expect(await rows('SELECT e.lemma, s.occurrences FROM story_lemmas s JOIN dict_entries e ON e.id = s.entry_id WHERE s.story_id=$1 AND e.lemma = $2', [ID, 'kávé'])).toEqual([
        { lemma: 'kávé', occurrences: 2 }
      ]);
    }
  });

  it('requires an explanation and versions notes with the reader text', async () => {
    await expect(load((s) => (s.notes = [{ hu: 'néni' }]))).rejects.toThrow(/notes\.0\.en/);
    const notes = [{ hu: 'néni', en: 'a polite word for an older woman' }];
    await load();
    await load((s) => (s.notes = [])); // same version as an omitted list
    await load((s) => Object.assign(s, { version: 3, notes }));
    expect((await getStory(ID))?.notes).toEqual(notes);
    await expect(load((s) => (s.version = 3))).rejects.toThrow(/bump 'version:'/);
    await load((s) => (s.version = 4));
    expect((await getStory(ID))?.notes).toEqual([]);
  });

  it('keeps the original hash without paragraph starts and versions a new break', async () => {
    await load();
    const [row] = await rows("SELECT provenance->>'contentHash' AS hash FROM stories WHERE id=$1");
    expect(row.hash).toBe('3d8a9b2ecce856c7');
    await load((s) => (s.sentences[1].paragraph = false));
    await expect(load((s) => (s.sentences[1].paragraph = true))).rejects.toThrow(/bump 'version:'/);
    await load((s) => {
      s.version++;
      s.sentences[1].paragraph = true;
    });
    expect((await getStory(ID))!.sentences.map((s) => s.paragraph)).toEqual([false, true]);
  });

  /** Gives card 1 a phrase without a clip of its own, so that it plays the sentence. */
  const noOwnClip = (s: any) => (s.phrases[0].hu = 'Egy kávét.');
  /** A shipped story whose sentence s15 was split: s28 is the answer that used to stand in it. */
  const shipped = (s: any) =>
    Object.assign(s, parse(readFileSync('content/stories/B1/egyedul-megyek.yaml', 'utf8')), { id: ID, version: 2, status: 'draft' });
  it.each<{ name: string; first: string; added: string; card: number; joined: (s: any) => void; split: (s: any) => void }>([
    {
      name: 'the fixture',
      first: 's1',
      added: 's3',
      card: 1,
      joined: noOwnClip,
      split: (s) => {
        noOwnClip(s);
        const [whole, ...rest] = s.sentences;
        const part = (id: string, hu: string, en: string, from: number, to?: number) => ({ ...whole, id, hu, en, tokens: whole.tokens.slice(from, to) });
        s.sentences = [part('s1', SPLIT[0], "I'd like a coffee", 0, 3), part('s3', SPLIT[1], 'and two apples.', 3), ...rest];
      }
    },
    {
      name: 'a shipped story',
      first: 's15',
      added: 's28',
      card: 3,
      joined: (s) => {
        shipped(s);
        const at = s.sentences.findIndex((x: any) => x.id === 's15');
        const [question, answer] = s.sentences.splice(at, 2);
        expect(answer.id).toBe('s28');
        const both = (key: string) => `${question[key]} ${answer[key]}`;
        s.sentences.splice(at, 0, { ...question, hu: both('hu'), en: both('en'), tokens: [...question.tokens, ...answer.tokens] });
      },
      split: shipped
    }
  ])('splits a sentence of $name in two: what a learner has stays, and its card plays the shorter clip', async ({ first, added, card, joined, split }) => {
    await load(joined);
    const old = (await getStory(ID))!.sentences;
    const at = old.findIndex((s) => s.sid === first);
    const me = await getOrCreateUserByEmail(`story-${randomUUID()}@example.com`);
    const done = await getOrCreateUserByEmail(`story-${randomUUID()}@example.com`);
    await saveReading(me.id, ID, { position: at + 1 });
    await saveReading(done.id, ID, { position: old.length - 1, finish: { readingId: randomUUID(), met: {} } });
    expect(await recordDictation(me.id, `story:${ID}:${first}`, 'correct')).toBe(true);
    const history = () => rows("SELECT id, ref, occurred_at FROM attempt_log WHERE user_id=$1 AND source='story'", [me.id]);
    const practised = await history();
    expect(practised.map((r) => r.ref)).toEqual([`story:${ID}:${first}`]);

    const cards = () => rows("SELECT id, payload FROM srs_items WHERE starts_with(id, 'phrase:' || $1 || ':') ORDER BY id");
    const savedVersion = async () => (await (await offlineVersions({} as never)).json())[`/read/${ID}`];
    const before = await cards();
    expect(before[card - 1].payload.audioUrl).toBe(audioUrlFor(old[at].hu));
    expect(await savedVersion()).toBe(2);

    await load((s) => {
      split(s);
      s.version = 3;
    });
    const now = (await getStory(ID))!.sentences;
    expect(now.map((s) => s.sid)).toEqual(old.flatMap((s) => (s.sid === first ? [first, added] : [s.sid])));
    expect(`${now[at].hu} ${now[at + 1].hu}`).toBe(old[at].hu);

    // The place is a number, so past the split it is one sentence earlier: nothing unread is skipped.
    expect(await storyProgress(me.id, ID)).toEqual({ status: 'started', lastPosition: at + 1 });
    expect(await storyProgress(done.id, ID)).toEqual({ status: 'finished', lastPosition: old.length - 1 });
    expect(await history()).toEqual(practised);
    for (const sid of [first, added]) expect(await recordDictation(me.id, `story:${ID}:${sid}`, 'correct')).toBe(true);
    // The same cards with the same text; the one the sentence says now plays the shorter clip.
    const expected = structuredClone(before);
    expected[card - 1].payload.audioUrl = audioUrlFor(now[at].hu);
    expect(await cards()).toEqual(expected);
    expect(await savedVersion()).toBe(3); // so a copy saved for offline use is fetched again
    for (const user of [me, done]) await deleteUserById(user.id);
  });

  it('stores the exam topic, and takes it away when it leaves the file', async () => {
    const topic = () => rows('SELECT exam_topic FROM stories WHERE id=$1');
    await load((s) => (s.examTopic = 'rights-duties'));
    expect(await topic()).toEqual([{ exam_topic: 'rights-duties' }]);
    await load();
    expect(await topic()).toEqual([{ exam_topic: null }]);
  });

  describe.each<[string, RegExp, 'current' | 'stale', (s: any) => void]>([
    ['a stale pass', /changed since it passed/, 'stale', () => {}],
    // Its record matches: the gloss alone refuses it.
    ['a drafted gloss', /still a draft/, 'current', (s) => (s.sentences[0].tokens[0].g += ' ??')]
  ])('a reviewed story with %s', (_, message, pass, spoil) => {
    const changed = (s: any) => {
      Object.assign(s, { status: 'reviewed', version: 3, title: 'New' });
      spoil(s);
    };
    const published = async () => {
      await clean();
      await load((s) => (s.status = 'reviewed'), true, 'current');
      return rows('SELECT title, content_version, status FROM stories WHERE id=$1');
    };

    it('stops the import', async () => {
      await published();
      await expect(load(changed, true, pass)).rejects.toThrow(message);
    });

    it('stays as it was, or out, where the site is starting', async () => {
      const before = await published();
      vi.stubEnv('KEEP_REFUSED_CONTENT', '1');
      try {
        expect(await load(changed, true, pass)).toBe('0 stories, 1 REFUSED (see WARN)');
        expect(await getStory(ID)).toBeDefined(); // refused is not withdrawn
        expect(await rows('SELECT title, content_version, status FROM stories WHERE id=$1')).toEqual(before);
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(`WARN /read/${ID} was NOT imported`));
        await clean();
        await load(changed, true, pass);
        expect(await rows('SELECT 1 FROM stories WHERE id=$1')).toEqual([]);
      } finally {
        vi.unstubAllEnvs();
      }
    });
  });

  describe('a story that is withdrawn', () => {
    const reviewed = (s: any) => (s.status = 'reviewed');
    const asLive = (change: (s: any) => void) => load(change, true, 'current', false);
    const nothing = () => type.importAll(client as unknown as pg.PoolClient, []);

    it.each([
      ['removed from the content', nothing],
      ['a draft again', () => asLive(() => {})]
    ])('is served no more once it is %s, keeps its rows, and comes back', async (_, withdraw) => {
      await clean();
      await asLive(reviewed);
      const me = await getOrCreateUserByEmail(`story-${randomUUID()}@example.com`);
      const read = async () => ({ listed: (await listStories()).some((s) => s.id === ID), page: !!(await getStory(ID)), saved: await saveReading(me.id, ID, { position: 1 }) });
      const answer = () => recordAttempt(me.id, `${ID}:q1`, 'correct');
      expect(await read()).toEqual({ listed: true, page: true, saved: true });
      expect(await answer()).toBe(true);

      await withdraw();
      expect(console.warn).toHaveBeenCalledWith(`WARN story retired, as it is no longer in the content: ${ID}`);
      expect(await read()).toEqual({ listed: false, page: false, saved: false });
      expect(await answer()).toBe('retired');
      expect(await findMistake(me.id, `${ID}:q1`, 'One', 'wrong')).toBeNull();
      expect(await storyProgress(me.id, ID)).toMatchObject({ lastPosition: 1 });

      await asLive(reviewed);
      expect(await read()).toEqual({ listed: true, page: true, saved: true });
      expect(await findMistake(me.id, `${ID}:q1`, 'One', 'wrong')).not.toBeNull();
      await deleteUserById(me.id);
    });

    it('was never more than a draft: the live site has nothing of it, and development serves it', async () => {
      await clean();
      await asLive(() => {});
      expect(await rows('SELECT 1 FROM stories WHERE id=$1')).toEqual([]);
      await load();
      expect(await getStory(ID)).toMatchObject({ status: 'draft' });
      await asLive(() => {}); // the same database, now imported as the live site does
      expect(await getStory(ID)).toBeUndefined();
    });
  });

  it('refuses a changed story with the same version', async () => {
    await load();
    await expect(load((s) => (s.sentences[0].en = 'A coffee and two apples, please.'))).rejects.toThrow(/bump 'version:'/);
  });

  it('refuses a sentence without audio and a picture that is not in the manifest', async () => {
    await expect(
      load((s) => {
        s.version = 3;
        s.sentences = [{ ...s.sentences[1], hu: 'Ez a kávé nagyon finom?' }];
        delete s.phrases;
      })
    ).rejects.toThrow(/x\.yaml s2/);
    await expect(
      load((s) => {
        s.version = 3;
        s.illustration = { file: 'stories/nowhere.webp', alt: 'x', prompt: 'x', seed: 1 };
      })
    ).rejects.toThrow(/nowhere\.webp/);
    await expect(load((s) => Object.assign(s.sentences[1], { image: { file: 'stories/nowhere.webp', alt: 'x', prompt: 'x', seed: 0 } }))).rejects.toThrow(/x\.yaml s2: missing image/);
  });

  it('gives the reader the picture of a sentence, without the prompt it was made from', async () => {
    const file = 'exams/seasons-winter.webp';
    await load((s) => Object.assign(s.sentences[1], { image: { file, alt: 'A snowman.', prompt: 'x', seed: 0 } }));
    expect((await getStory(ID))!.sentences.map((s) => s.image)).toEqual([null, { file, alt: 'A snowman.' }]);
  });

  it('keeps a question that left the story, with its old version', async () => {
    await load();
    await load((s) => {
      s.version = 3;
      s.questions[2].id = 'q4';
    });
    expect(await rows('SELECT id, content_version FROM exercises WHERE story_id=$1 ORDER BY id')).toEqual([
      { id: `${ID}:q1`, content_version: 3 },
      { id: `${ID}:q2`, content_version: 3 },
      { id: `${ID}:q3`, content_version: 2 },
      { id: `${ID}:q4`, content_version: 3 }
    ]);
  });

  it('makes a review card of each phrase, under the number that the file gives it', async () => {
    const cards = async () =>
      Object.fromEntries((await rows("SELECT id, payload FROM srs_items WHERE starts_with(id, 'phrase:' || $1 || ':') AND kind = 'phrase'")).map((r) => [r.id.split(':')[2], r.payload]));
    const clip = (hu: string) => audioUrlFor(hu, 'f');
    await load((s) => (s.version = 200));
    const [one, two, three] = [
      { front: 'Kérek egy kávét.', back: 'A coffee, please.', audioUrl: clip('Kérek egy kávét.') },
      { front: 'Ez a kávé nagyon finom!', back: 'This coffee is very tasty!', audioUrl: clip('Ez a kávé nagyon finom!') },
      { front: 'Köszönöm szépen!', back: 'Thank you very much!', audioUrl: clip('Köszönöm szépen!') }
    ];
    expect(await cards()).toEqual({ 1: one, 2: two, 3: three });

    // The first is removed, the others change places, one's English and the other's Hungarian are corrected, and one is new.
    await load((s) => {
      s.version = 201;
      const [, finom, thanks] = s.phrases;
      s.phrases = [{ ...thanks, en: 'Thanks a lot!' }, { ...finom, hu: 'A kávé nagyon finom!' }, { n: 4, hu: 'Két almát.', en: 'Two apples.' }];
    });
    const now = {
      1: one,
      2: { ...two, front: 'A kávé nagyon finom!' },
      3: { ...three, back: 'Thanks a lot!' },
      // No clip of its own: it plays the sentence that holds it.
      4: { front: 'Két almát.', back: 'Two apples.', audioUrl: clip('Kérek egy kávét és két almát.') }
    };
    expect(await cards()).toEqual(now);

    await type.importAll(client as unknown as pg.PoolClient, []); // the story is withdrawn
    expect(await cards()).toEqual(now);
  });

  it('gives each line of a real-life dialogue, and the card of a phrase in it, the voice of its speaker', async () => {
    const hello = 'Jó napot kívánok!'; // has both voices
    const [woman, man] = ['három óra', 'kétszáz forint']; // each has one
    const voices = (hu: string) => ['f', 'm', 'n'].filter((v) => hasVoice(manifest, audioId(hu), v));
    expect([hello, woman, man].map(voices)).toEqual([['f', 'm'], ['n'], ['m']]);
    const line = (hu: string, speaker: string, i: number) => ({
      id: `s${i}`, hu, en: 'x', speaker, tokens: hu.replace(/[!.]/, '').split(' ').map((t) => ({ t, g: 'x', lemma: t.toLowerCase() }))
    });
    await load((s) =>
      Object.assign(s, {
        series: 'real-life', register: 'formal', version: 400, newWords: [],
        sentences: [line(hello, 'a', 1), line(woman, 'a', 2), line(man, 'b', 3), line(HUNDRED, 'b', 4)],
        phrases: [{ n: 1, hu: hello, en: 'Hello!' }, { n: 2, hu: 'Kétszáz forint.', en: '200 forints.' }, { n: 3, hu: 'Köszönöm szépen!', en: 'Thank you!' }, { n: 4, hu: HUNDRED, en: 'x' }]
      })
    );
    expect((await rows('SELECT audio_url FROM story_sentences WHERE story_id=$1 ORDER BY position')).map((r) => r.audio_url)).toEqual([
      audioUrlFor(hello), audioUrlFor(woman, 'n'), audioUrlFor(man, 'm'), audioUrlFor(HUNDRED, 'm')
    ]);
    expect((await rows("SELECT payload FROM srs_items WHERE starts_with(id, 'phrase:' || $1 || ':') ORDER BY id")).map((r) => r.payload)).toEqual([
      { front: hello, back: 'Hello!', audioUrl: audioUrlFor(hello), oneVoice: true },
      { front: 'Kétszáz forint.', back: '200 forints.', audioUrl: audioUrlFor(man, 'm'), oneVoice: true },
      { front: 'Köszönöm szépen!', back: 'Thank you!', audioUrl: audioUrlFor('Köszönöm szépen!') }, // nobody says it: both voices
      { front: HUNDRED, back: 'x', audioUrl: audioUrlFor(HUNDRED, 'm'), oneVoice: true }
    ]);
  });

  describe('the card of a phrase never gets another text', () => {
    const fronts = async () =>
      Object.fromEntries((await rows("SELECT id, payload->>'front' AS hu FROM srs_items WHERE starts_with(id, 'phrase:' || $1 || ':')")).map((r) => [r.id.split(':')[2], r.hu]));
    const kavet = { n: 1, hu: 'Kérek egy kávét.', en: 'Please.' };
    const almat = { n: 2, hu: 'Két almát.', en: 'Please.' }; // the same English on purpose
    const finom = { n: 3, hu: 'Ez a kávé nagyon finom!', en: 'This coffee is very tasty!' };
    const thanks = { n: 4, hu: 'Köszönöm szépen!', en: 'Thank you very much!' };
    let version = 300;
    const phrases = (...list: object[]) => load((s) => Object.assign(s, { version: ++version, phrases: list }));
    const old = { 1: kavet.hu, 2: almat.hu, 3: finom.hu };

    beforeEach(async () => {
      await phrases(kavet, almat, finom);
      expect(await fronts()).toEqual(old);
    });

    it('when one of two with the same English is removed and the other corrected', async () => {
      await phrases(almat, finom, thanks);
      await phrases({ ...almat, hu: 'Egy kávét és két almát.' }, finom, thanks);
      expect(await fronts()).toEqual({ ...old, 2: 'Egy kávét és két almát.', 4: thanks.hu });
    });

    it('when both happen in one import, or the list is put in another order', async () => {
      await phrases(finom, { ...almat, hu: 'Egy kávét és két almát.' }, thanks);
      expect(await fronts()).toEqual({ ...old, 2: 'Egy kávét és két almát.', 4: thanks.hu });
    });

    it.each<[string, object[], RegExp]>([
      ['numbers that changed places', [{ ...kavet, n: 2 }, { ...almat, n: 1 }, finom], /x\.yaml: phrase 2 "Kérek egy kávét\." .* of story-import-test: this phrase has the number 1/],
      ['another phrase under a number in use', [{ ...thanks, n: 1 }, almat, finom], /phrase 1 "Köszönöm szépen!".*belongs to "Kérek egy kávét\."/]
    ])('refuses %s', async (_, list, message) => {
      await expect(phrases(...list)).rejects.toThrow(message);
      expect(await fronts()).toEqual(old);
    });

    it('refuses the number of a phrase that was removed, also with the same English, and takes the phrase back', async () => {
      await phrases(almat, finom, thanks);
      await expect(phrases({ ...kavet, hu: 'Egy kávét és két almát.' }, almat, finom)).rejects.toThrow(/"Kérek egy kávét\." \(Please\.\), which was removed: use a new number/);
      await phrases(kavet, almat, finom);
      expect(await fronts()).toEqual({ ...old, 4: thanks.hu });
    });

    it('refuses a phrase without sound; where the site is starting, what was published stays', async () => {
      const silent = { n: 5, hu: 'Ez a kávé finom!', en: 'This coffee is tasty!' }; // no clip and no sentence says this
      await expect(phrases(almat, finom, silent)).rejects.toThrow(/x\.yaml phrase 5: missing f and m audio for "Ez a kávé finom!"/);
      vi.stubEnv('KEEP_REFUSED_CONTENT', '1');
      try {
        expect(await phrases(almat, finom, silent)).toBe('0 stories, 1 REFUSED (see WARN)');
      } finally {
        vi.unstubAllEnvs();
      }
      expect(await fronts()).toEqual(old);
      expect(await rows('SELECT phrases FROM stories WHERE id=$1')).toEqual([{ phrases: [kavet, almat, finom] }]);
    });
  });

  it('never gives a question to another story', async () => {
    const other = `${ID}-b`;
    await load();
    // `story-x` + `b-q1` and `story-x-b` + `q1`
    await load((s) => ((s.version = 90), (s.questions[0].id = 'b-q1')));
    await load((s) => (s.id = other));
    const owners = "SELECT story_id FROM exercises WHERE id = ANY($1) ORDER BY id";
    try {
      expect(await rows(owners, [[`${ID}:b-q1`, `${other}:q1`]])).toEqual([{ story_id: other }, { story_id: ID }]);
      await client.query('UPDATE exercises SET story_id=$1 WHERE id=$2', [other, `${ID}:q2`]);
      await expect(load((s) => ((s.version = 91), (s.questions[0].id = 'b-q1')))).rejects.toThrow(/exists and is not this story's/);
      expect(await rows(owners, [[`${ID}:q2`]])).toEqual([{ story_id: other }]);
    } finally {
      await client.query('DELETE FROM exercises WHERE story_id = ANY($1)', [[ID, other]]);
      await client.query('DELETE FROM stories WHERE id = ANY($1)', [[ID, other]]);
    }
  });

  it('refuses a reviewed story that has not passed the level check', async () => {
    await expect(load((s) => (s.status = 'reviewed'), true)).rejects.toThrow(/status reviewed, but it has no recorded pass/);
  });

  it('lets an exercise belong to one thing only', async () => {
    await load((s) => (s.version = 3));
    await expect(client.query("UPDATE exercises SET lesson_id='a1-smoke-test' WHERE id=$1", [`${ID}:q1`])).rejects.toThrow(/exercises_one_owner|foreign key/);
    await expect(client.query('UPDATE exercises SET story_id=NULL WHERE id=$1', [`${ID}:q1`])).rejects.toThrow(/exercises_one_owner/);
  });

  it('records an answer as a story answer, without lesson progress; and nothing while reading is switched off', async () => {
    await load((s) => (s.version = 4));
    const user = await getOrCreateUserByEmail(`story-${Date.now()}@example.com`);
    const count = async () => ({
      events: await rows('SELECT source FROM attempt_log WHERE user_id=$1', [user.id]),
      lessons: (await rows('SELECT 1 FROM lesson_progress WHERE user_id=$1', [user.id])).length
    });
    try {
      features.readIsOff = true;
      expect(await recordAttempt(user.id, `${ID}:q1`, 'correct')).toBe(false);
      expect(await count()).toEqual({ events: [], lessons: 0 });
      features.readIsOff = false;
      expect(await recordAttempt(user.id, `${ID}:q1`, 'correct')).toBe(true);
      expect(await count()).toEqual({ events: [{ source: 'story' }], lessons: 0 });
      const explain = () => findMistake(user.id, `${ID}:q1`, 'One', 'wrong');
      expect(await explain()).toMatchObject({ title: 'Kérek egy kávét', expected: 'Two' });
      features.readIsOff = true;
      expect(await explain()).toBeNull();
    } finally {
      features.readIsOff = false;
      await deleteUserById(user.id);
    }
  });
});
