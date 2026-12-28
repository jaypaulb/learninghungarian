import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { getDb } from '$lib/server/db';
import { attemptLog, drillFrames, drills, reviewLog, userSkillState } from '$lib/server/db/schema';
import practiceCard from '$lib/server/today/cards/practice';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import { listDrills, suggestedDrills } from './hub';
import { drillItems } from './items';
import { recordDrillAnswer } from './record';
import { buildRound } from './round';

const DRILL = 'drill-inessive';
const newUser = async () => (await getOrCreateUserByEmail(`drills-${randomUUID()}@example.com`)).id;

describe.skipIf(!process.env.DATABASE_URL)('drills', { timeout: 30_000 }, () => {
  const CHOICE = `test-${randomUUID()}`;
  beforeAll(async () => {
    execFileSync('node', ['scripts/import-content.js'], { env: { ...process.env, CONTENT_DIR: 'content' } });
    await getDb().insert(drills).values({ id: CHOICE, title: 'T', skill: 'plural', level: 'C2', status: 'draft', srs: [], contentVersion: 1, contentHash: '' });
    await getDb().insert(drillFrames).values({
      drillId: CHOICE,
      id: 'c1',
      position: 0,
      frame: { id: 'c1', ask: 'choice', hu: 'A(z) ___ vagyok.', en: 'I am in the shop.', options: ['boltban', 'bolton'], answer: 'boltban', why: 'Inside: -ban.' }
    });
  });
  afterAll(async () => void (await getDb().delete(drills).where(eq(drills.id, CHOICE))));

  describe('import', () => {
    const type = contentTypes.find((t) => t.name === 'drills')!;
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    const doc = (fillers: Record<string, string>, extra = {}) => ({
      id: `test-${randomUUID()}`, title: 'T', skill: 'plural', level: 'A1', version: 1, status: 'draft', srs: [], file: 'd.yaml',
      frames: [{ id: 'f1', ask: 'form', hu: 'A(z) ___.', en: 'The ___.', tags: ['inessive', 'sg'], fillers }],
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
      // olvas is a verb, so it has no inessive; ír (Irish) has írben and írban.
      const error = await run([doc({ bolt: 'shop', olvas: 'read', ír: 'Irish' })]).catch((e: Error) => e.message);
      expect(error).toMatch(/d\.yaml frame f1: "olvas" has no such form for \[inessive, sg\]/);
      expect(error).toMatch(/"ír" has 2 such forms/);
      expect(error).not.toContain('"bolt"');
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

  it('makes one item of a choice frame', async () => {
    const [item] = await drillItems(CHOICE);
    const { options, correctIndex } = item.exercise.payload as { options: string[]; correctIndex: number };
    expect(item).toMatchObject({ ref: `drill:${CHOICE}:c1:boltban`, exercise: { type: 'mcq' }, sentence: 'A boltban vagyok.', why: 'Inside: -ban.' });
    expect(options[correctIndex]).toBe('boltban');
  });

  it('never repeats a pair in a round, and gives what there is', async () => {
    for (let i = 0; i < 20; i++) {
      const refs = (await buildRound(DRILL, null)).map((r) => r.ref);
      expect(new Set(refs).size).toBe(10);
    }
    expect(await buildRound(CHOICE, null)).toHaveLength(1);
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

  it('suggests a drill for a weak skill, on the hub and on Today', async () => {
    const userId = await newUser();
    expect(await suggestedDrills(userId)).toEqual([]);
    expect(await practiceCard.load(getDb(), userId)).toBeNull();
    for (let i = 0; i < 5; i++) await recordDrillAnswer(userId, `drill:${DRILL}:i-am:bolt`, 'accent');
    expect((await suggestedDrills(userId)).map((d) => d.id)).toEqual([DRILL]);
    expect(await practiceCard.load(getDb(), userId)).toMatchObject({ action: expect.stringMatching(/^Practise: /), href: `/practice/${DRILL}` });
    const listed = (await listDrills(userId)).find((d) => d.id === DRILL)!;
    expect(listed.score).toBeCloseTo(0.7, 5);
    expect((await listDrills(null)).find((d) => d.id === DRILL)!.score).toBeNull();
  });
});
