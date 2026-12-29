import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { english } from '#lib/i18n.ts';
import { getDb } from '#lib/server/db/index.ts';
import { attemptLog, drillFrames, drills, reviewLog, userSkillState } from '#lib/server/db/schema.ts';
import practiceCard from '#lib/server/today/cards/practice.ts';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import '#lib/server/seo/sources/drills.ts';
import { sitemap } from '#lib/server/seo/sitemap.ts';
import { getDrill, listDrills, suggestedDrills } from './hub';
import { drillItems, itemsOf } from './items';
import { recordDrillAnswer } from './record';
import { buildRound } from './round';

const DRILL = 'drill-inessive';
const newUser = async () => (await getOrCreateUserByEmail(`drills-${randomUUID()}@example.com`)).id;

describe.skipIf(!process.env.DATABASE_URL)('drills', { timeout: 30_000 }, () => {
  describe('import', () => {
    const type = contentTypes.find((t) => t.name === 'drills')!;
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    const doc = (fillers: Record<string, string>, extra = {}) => ({
      id: `test-${randomUUID()}`, title: 'T', skill: 'plural', level: 'A1', version: 1, status: 'draft', srs: [], file: 'd.yaml',
      frames: [{ id: 'f1', ask: 'form', hu: 'A(z) ___.', en: 'The ___.', pos: 'noun', tags: ['inessive', 'sg'], fillers }],
      ...extra
    });
    // Everything in a transaction that is rolled back. A temporary dict_entries hides the real one, which other tests are reading.
    const dictionary = (words: number) => `CREATE TEMP TABLE dict_entries (LIKE public.dict_entries);
      INSERT INTO dict_entries (id, lemma, lemma_plain, pos, glosses, glosses_text, source_url)
      SELECT -n, 'x' || n, 'x', 'noun', '[]', '', '' FROM generate_series(1, ${words}) n`;
    const run = async (docs: unknown[], prepare = 'SELECT 1') => {
      await client.query('BEGIN');
      try {
        await client.query(prepare);
        return await type.importAll(client as never, docs);
      } finally {
        await client.query('ROLLBACK');
      }
    };
    beforeAll(() => client.connect());
    afterAll(() => client.end());

    it('names every filler without exactly one form for the tags', async () => {
      // olvas is a verb; ír (Irish) has írben and írban.
      const error = await run([doc({ bolt: 'shop', olvas: 'read', ír: 'Irish' })]).catch((e: Error) => e.message);
      expect(error).toMatch(/d\.yaml frame f1: "olvas" is not a noun in the dictionary \(asked for: noun \[inessive, sg\]\)/);
      expect(error).toMatch(/"ír" has 2 such forms/);
      expect(error).not.toContain('"bolt"');
    });

    it('goes by the part of speech: a second reading as another one does not count', async () => {
      const frame = (pos: string, word: string, tags: string[]) => ({ id: 'f1', ask: 'form', hu: '___.', en: '___.', pos, tags, fillers: { [word]: 'x' } });
      // vár (castle; to wait) and nappali (living room; daytime) are two entries each.
      for (const [pos, word, tags, form] of [
        ['verb', 'vár', ['1sg', 'indefinite', 'present'], 'várok'],
        ['noun', 'vár', ['inessive', 'sg'], 'várban'],
        ['noun', 'nappali', ['inessive', 'sg'], 'nappaliban']
      ] as const) {
        await run([doc({}, { frames: [frame(pos, word, [...tags])] })]);
        const [item] = await itemsOf('t', [frame(pos, word, [...tags]) as never]);
        expect(item.exercise.payload).toMatchObject({ answer: form });
      }
      const mixed = await itemsOf('t', [frame('verb', 'vár', ['1sg', 'indefinite', 'present']), frame('noun', 'vár', ['inessive', 'sg'])] as never);
      expect(mixed.map((item) => item.exercise.payload)).toMatchObject([{ answer: 'várok' }, { answer: 'várban' }]);
      await expect(run([doc({}, { frames: [frame('noun', 'vár', ['1sg', 'indefinite', 'present'])] })])).rejects.toThrow('"vár" has no such form');
      expect(await itemsOf('t', [frame('noun', 'vár', ['1sg', 'indefinite', 'present']) as never])).toEqual([]);
    });

    it('retires a drill that is gone, keeps its rows, and takes it back', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const [gone, stays] = [doc({ bolt: 'shop' }), doc({ bolt: 'shop' })];
      await client.query('BEGIN');
      try {
        const state = async () =>
          (await client.query('SELECT d.retired_at IS NOT NULL AS retired, count(f.id)::int AS frames FROM drills d LEFT JOIN drill_frames f ON f.drill_id = d.id WHERE d.id = ANY($1) GROUP BY d.id ORDER BY d.id = $2', [[gone.id, stays.id], stays.id])).rows;
        const kept = { retired: false, frames: 1 };
        await type.importAll(client as never, [gone, stays]);
        expect(await state()).toEqual([kept, kept]);
        await type.importAll(client as never, [stays]);
        expect(await state()).toEqual([{ retired: true, frames: 1 }, kept]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining(`drill retired, as it is no longer in the content: ${gone.id}`));
        await type.importAll(client as never, [gone, stays]);
        expect(await state()).toEqual([kept, kept]);
      } finally {
        await client.query('ROLLBACK');
        warn.mockRestore();
      }
    });

    it('refuses a word that a full dictionary lacks, and only warns with the sample', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await expect(run([doc({ qwertz: 'nothing' })], dictionary(20_001))).rejects.toThrow('"qwertz" is not in the dictionary');
      await run([doc({ qwertz: 'nothing' })], dictionary(100));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('"qwertz" is not in the dictionary sample'));
      warn.mockRestore();
    });

    it('skips the form check, with a warning, while the dictionary is empty', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await expect(run([doc({ olvas: 'read' })], dictionary(0))).resolves.toBe('1 drills');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('the dictionary is empty'));
      warn.mockRestore();
    });

    it('refuses an unknown review card, and changed frames without a new version', async () => {
      await expect(run([doc({ bolt: 'shop' }, { srs: ['grammar:nope'] })])).rejects.toThrow('no lesson has the srs item "grammar:nope"');
      const first = doc({ bolt: 'shop' });
      await expect(run([first, { ...first, frames: [{ ...first.frames[0], en: 'A ___.' }] }])).rejects.toThrow(/drift guard/);
    });
  });

  it('makes one item of every filler, with the form from the dictionary', async () => {
    const items = await drillItems(DRILL);
    expect(items).toHaveLength(48);
    expect(items.find((i) => i.ref === `drill:${DRILL}:i-am:étterem`)).toEqual({
      ref: `drill:${DRILL}:i-am:étterem`,
      exercise: {
        id: `drill:${DRILL}:i-am:étterem`,
        type: 'fill_blank',
        payload: { prompt: 'Az ___ (étterem) vagyok.', answer: 'étteremben', translation: 'I am in the restaurant.' }
      },
      sentence: 'Az étteremben vagyok.',
      translation: 'I am in the restaurant.',
      why: undefined
    });
  });

  it('accepts a rare form, but does not show it', async () => {
    const frame = { id: 'f', ask: 'form', hu: 'Lejárt ___.', en: 'His ___ is up.', why: 'x', pos: 'noun', tags: ['poss-3sg', 'sg'], fillers: { idő: 'time' } };
    const [item] = await itemsOf('t', [frame as never]);
    expect(item).toMatchObject({ sentence: 'Lejárt ideje.', exercise: { payload: { answer: 'ideje', accept: ['idője'] } } });
    expect(item.also).toBeUndefined();
  });

  it('accepts every form of a word in a frame that takes several', async () => {
    const frame = { id: 'f1', ask: 'form', hu: '___!', en: '___!', pos: 'verb', tags: ['2sg', 'indefinite', 'present', 'subjunctive'], fillers: { vár: 'Wait' } };
    const [item] = await itemsOf('t', [{ ...frame, several: true } as never]);
    expect(item).toMatchObject({ sentence: 'Várj!', also: ['várjál'], exercise: { payload: { answer: 'várj', accept: ['várjál'] } } });
    expect(await itemsOf('t', [frame as never])).toEqual([]);
  });

  it('makes one item of a choice frame', async () => {
    const frame = { id: 'c1', ask: 'choice', hu: 'A(z) ___ vagyok.', en: 'I am in the shop.', options: ['boltban', 'bolton'], answer: 'boltban', why: 'Inside: -ban.' } as const;
    const [item] = await itemsOf('t', [{ ...frame, options: [...frame.options] }]);
    const { options, correctIndex } = item.exercise.payload as { options: string[]; correctIndex: number };
    expect(item).toMatchObject({ ref: 'drill:t:c1:boltban', exercise: { type: 'mcq' }, sentence: 'A boltban vagyok.', why: 'Inside: -ban.' });
    expect(options[correctIndex]).toBe('boltban');
  });

  it('never repeats a pair in a round, and gives what there is', async () => {
    for (let i = 0; i < 20; i++) {
      const refs = (await buildRound(DRILL, null)).map((r) => r.ref);
      expect(new Set(refs).size).toBe(10);
    }
    expect(await buildRound(DRILL, null, 100)).toHaveLength(48);
    expect(await buildRound('no-such-drill', null)).toEqual([]);
  });

  it('prefers what was answered wrong in the last 30 days, until it is answered right', async () => {
    const userId = await newUser();
    const ref = (word: string) => `drill:${DRILL}:i-am:${word}`;
    const ago = (days: number) => ({ occurredAt: new Date(Date.now() - days * 864e5) });
    await recordDrillAnswer(userId, ref('bolt'), 'wrong', ago(2));
    await recordDrillAnswer(userId, ref('kert'), 'wrong', ago(3));
    await recordDrillAnswer(userId, ref('kert'), 'correct', ago(1));
    await recordDrillAnswer(userId, ref('vár'), 'wrong');
    await getDb().update(attemptLog).set(ago(31)).where(sql`user_id = ${userId} AND ref = ${ref('vár')}`);
    for (let i = 0; i < 10; i++) expect((await buildRound(DRILL, userId, 1)).map((r) => r.ref)).toEqual([ref('bolt')]);
    expect((await buildRound(DRILL, userId)).map((r) => r.ref)).toContain(ref('bolt'));
  });

  it('stores an answer once, scores the skill and reviews the card the lesson made', async () => {
    const userId = await newUser();
    const ref = `drill:${DRILL}:i-am:bolt`;
    const event = { eventId: randomUUID() };
    expect(await recordDrillAnswer(userId, ref, 'wrong', event)).toBe(true);
    expect(await recordDrillAnswer(userId, ref, 'correct', event)).toBe(true);
    const mine = <T extends { userId: unknown }>(table: T) => getDb().select().from(table as never).where(eq((table as never as typeof attemptLog).userId, userId));
    expect(await mine(attemptLog)).toMatchObject([{ source: 'drill', ref, exerciseId: null, result: 'wrong', eventId: event.eventId }]);
    expect(await mine(userSkillState)).toMatchObject([{ tag: 'inessive-superessive', attempts: 1, correct: 0, score: 0 }]);
    expect(await mine(reviewLog)).toMatchObject([
      { srsItemId: 'grammar:vowel-harmony-ban-ben', skill: 'reading', modality: 'text', direction: 'production', rating: 1, eventId: event.eventId }
    ]);
  });

  it('stores nothing for an item that does not exist', async () => {
    const userId = await newUser();
    for (const ref of ['', 'drill:', `drill:${DRILL}`, `drill:${DRILL}:i-am:iskola`, `drill:nope:i-am:bolt`, `story:${DRILL}:i-am:bolt`]) {
      expect(await recordDrillAnswer(userId, ref, 'correct'), ref).toBe(false);
    }
    expect(await getDb().select().from(attemptLog).where(eq(attemptLog.userId, userId))).toEqual([]);
  });

  it('leaves a retired drill out of the hub, the suggestions, the sitemap, rounds and recording', async () => {
    const userId = await newUser();
    const id = `test-${randomUUID()}`;
    const ref = `drill:${id}:c1:boltban`;
    const db = getDb();
    await db.insert(drills).values({ id, title: 'T', skill: 'plural', level: 'C2', status: 'reviewed', srs: [], contentVersion: 1, contentHash: '', retiredAt: new Date() });
    try {
      await db.insert(drillFrames).values({
        drillId: id,
        id: 'c1',
        position: 0,
        frame: { id: 'c1', ask: 'choice', hu: 'A(z) ___ vagyok.', en: 'I am in the shop.', options: ['boltban', 'bolton'], answer: 'boltban' }
      });
      await db.insert(userSkillState).values({ userId, tag: 'plural', attempts: 9, correct: 0, score: 0 });
      expect((await listDrills(userId)).map((d) => d.id)).not.toContain(id);
      expect(await getDrill(id)).toBeUndefined();
      expect((await suggestedDrills(userId)).map((d) => d.id)).not.toContain(id);
      const urls = JSON.stringify(await sitemap('https://example.com', 'drills'));
      expect(urls).toContain(DRILL);
      expect(urls).not.toContain(id);
      expect(await buildRound(id, userId)).toEqual([]);
      expect(await recordDrillAnswer(userId, ref, 'correct')).toBe(false);
      expect(await db.select().from(attemptLog).where(eq(attemptLog.userId, userId))).toEqual([]);
    } finally {
      await db.delete(drills).where(eq(drills.id, id));
    }
  });

  it('suggests a drill for a weak skill, on the hub and on Today', async () => {
    const userId = await newUser();
    expect(await suggestedDrills(userId)).toEqual([]);
    expect(await practiceCard.load(getDb(), userId, english)).toBeNull();
    for (let i = 0; i < 5; i++) await recordDrillAnswer(userId, `drill:${DRILL}:i-am:bolt`, 'accent');
    expect((await suggestedDrills(userId)).map((d) => d.id)).toEqual([DRILL]);
    expect(await practiceCard.load(getDb(), userId, english)).toMatchObject({ action: expect.stringMatching(/^Practise: /), href: `/practice/${DRILL}` });
    const listed = (await listDrills(userId)).find((d) => d.id === DRILL)!;
    expect(listed.score).toBeCloseTo(0.7, 5);
    expect((await listDrills(null)).find((d) => d.id === DRILL)!.score).toBeNull();
  });

  describe('listening drills', () => {
    it('give each item with its clip, and the write item after it', async () => {
      const items = await drillItems('drill-times-by-ear');
      expect(items).toHaveLength(120);
      const [heard, written] = items;
      expect(heard).toMatchObject({ ref: 'drill:drill-times-by-ear:bank:1:00', sentence: 'egy óra', translation: '1:00' });
      expect(heard.exercise).toMatchObject({ type: 'listening', payload: { mode: 'transcribe', quantity: { of: 'time', value: '1:00' } } });
      expect((heard.exercise.payload as { audioUrl: string }).audioUrl).toMatch(/^\/audio\/n\/\w+\.mp3\?v=[a-f0-9]{12}$/);
      expect(written).toMatchObject({ ref: 'drill:drill-times-by-ear:bank:write-1:00', exercise: { type: 'fill_blank' } });
      // The second voice has an address of its own, which the voice switch leaves alone.
      expect((items[2].exercise.payload as { audioUrl: string }).audioUrl).toMatch(/^\/audio\/m\//);
    });

    it('offers four dates to pick from, the right one among them', async () => {
      const [item] = await drillItems('drill-dates-by-ear');
      const { options, correctIndex } = item.exercise.payload as { options: string[]; correctIndex: number };
      expect(new Set(options).size).toBe(4);
      expect(options[correctIndex]).toBe(item.translation);
    });

    it('never asks an item that was stored without a clip', async () => {
      const frame = { id: 'f', ask: 'listen', of: 'number', write: true, items: [{ hu: 'egy', en: '1', value: '1', voice: 'n' }] };
      expect(await itemsOf('t', [frame as never])).toEqual([]);
    });

    it('records an answer under a ref with a colon in it', async () => {
      const user = await newUser();
      expect(await recordDrillAnswer(user, 'drill:drill-times-by-ear:bank:write-7:30', 'correct', { eventId: randomUUID() })).toBe(true);
      const [row] = await getDb().select().from(userSkillState).where(eq(userSkillState.userId, user));
      expect(row.tag).toBe('numbers');
    });
  });
});
