import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inArray, eq } from 'drizzle-orm';
import { parse } from 'yaml';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '#lib/server/db/index.ts';
import { contentReviews, drillFrames, drills, reviewQueueItems } from '#lib/server/db/schema.ts';
import { getDrill, listDrills } from './hub';
import { buildRound } from './round';
import { drillItems, itemsOf } from './items';
import { recordingCredits } from './credits';
import { recordDrillAnswer } from './record';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import type { DrillFrame } from './items';

const VOICES = ['f', 'm', 'f2', 'm2', 'f3', 'commons'];
const credit = { author: `Author ${randomUUID()}`, licence: 'CC BY-SA 3.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/3.0', url: 'https://commons.wikimedia.org/wiki/File:x.ogg' };
const pairs = [[{ hu: 'kor', en: 'age', credit }, { hu: 'kór', en: 'disease' }]] as Extract<DrillFrame, { ask: 'hear' }>['pairs'];
const twoPairs = [...pairs, [{ hu: 'hal', en: 'fish' }, { hu: 'hall', en: 'to hear' }]] as typeof pairs;
const framesOf = (of: typeof pairs): DrillFrame[] => [{ id: 'which', ask: 'hear', pairs: of }, { id: 'same', ask: 'same', pairs: of }];
const frames = framesOf(pairs);
const made: string[] = [];

type Reviews = Record<string, 'ok' | 'fix'>;
/** A drill of its own, whose clips have these latest reviews: `ok`, `fix`, or none. `more` is for the words of a second pair. */
async function drill(kor: Reviews, kór: Reviews, more?: { hal: Reviews; hall: Reviews }) {
  const id = `sounds-${randomUUID()}`;
  made.push(id);
  await getDb().insert(drills).values({ id, title: 'T', skill: 'vowel-length', level: 'A1', status: 'draft', srs: [], contentVersion: 1, contentHash: 'x' });
  await getDb().insert(drillFrames).values(framesOf(more ? twoPairs : pairs).map((frame, position) => ({ drillId: id, id: frame.id, position, frame })));
  for (const [word, reviews] of Object.entries({ kor, kór, ...more }))
    for (const voice of VOICES) {
      const [item] = await getDb()
        .insert(reviewQueueItems)
        .values({ kind: 'audio', ownerId: id, ref: `${voice}/${word}`, hu: word, audioUrl: `/audio/${voice}/${word}.mp3`, contentHash: randomUUID() })
        .returning();
      if (reviews[voice]) await getDb().insert(contentReviews).values({ itemId: item.id, contentHash: item.contentHash, hu: word, verdict: reviews[voice] });
    }
  return id;
}
const ok = (...voices: string[]) => Object.fromEntries(voices.map((v) => [v, 'ok' as const]));
const heard = (items: { exercise: { payload: unknown } }[]) =>
  items.flatMap((i) => Object.entries(i.exercise.payload as object).flatMap(([k, v]) => (k.endsWith('Url') ? [v as string] : [])));

describe.skipIf(!process.env.DATABASE_URL)('sound pairs', { timeout: 30_000 }, () => {
  let mixed: string;
  beforeAll(async () => {
    mixed = await drill({ ...ok('f', 'f2', 'm2'), m: 'fix' }, { ...ok('f', 'm', 'commons'), f3: 'fix' });
  });
  afterEach(() => void vi.restoreAllMocks());
  afterAll(async () => {
    await getDb().delete(reviewQueueItems).where(inArray(reviewQueueItems.ownerId, made));
    await getDb().delete(drills).where(inArray(drills.id, made));
  });

  it('asks both tasks both ways, and never plays a clip whose latest review is not ok', async () => {
    const allowed = ['f/kor', 'f2/kor', 'm2/kor', 'f/kór', 'm/kór', 'commons/kór'].map((c) => `/audio/${c}.mp3`);
    const played = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const items = await drillItems(mixed);
      expect(items.map((item) => item.ref.split(':').slice(2).join(':'))).toEqual([
        'which:kor-kór-kor', 'which:kor-kór-kór', 'same:kor-kór-same', 'same:kor-kór-different'
      ]);
      for (const item of items) {
        const p = item.exercise.payload as { audioUrl: string; secondUrl?: string; options: string[]; correctIndex: number };
        const words = [p.audioUrl, p.secondUrl].flatMap((u) => u?.split('/')[3].replace('.mp3', '') ?? []);
        if (!p.secondUrl) expect(p.options[p.correctIndex]).toBe(words[0]);
        else {
          expect(p.options[p.correctIndex]).toBe(words[0] === words[1] ? 'Same' : 'Different');
          // The same voice twice would give the answer away.
          expect(p.audioUrl.split('/')[2]).not.toBe(p.secondUrl.split('/')[2]);
        }
      }
      heard(items).forEach((url) => played.add(url));
    }
    expect([...played].filter((url) => !allowed.includes(url))).toEqual([]);
  });

  it.each([1, 2])('makes a round of 20 from %i pairs, in several voices, and no clip in two questions running', async (count) => {
    const three = ok('f', 'm', 'f2');
    const id = await drill(three, { ...three, m2: 'fix' }, count === 2 ? { hal: three, hall: three } : undefined);
    for (let seed = 1; seed <= 30; seed++) {
      // Fixed draws (a Lehmer generator). Some of them leave only questions that would repeat a clip just heard.
      let state = seed;
      vi.spyOn(Math, 'random').mockImplementation(() => (state = (state * 48271) % 2147483647) / 2147483647);
      const round = await buildRound(id, null, 20);
      expect(round).toHaveLength(20);
      // Every question is asked before any is asked again.
      const all = 4 * count;
      for (let i = 0; i + all <= 20; i += all) expect(new Set(round.slice(i, i + all).map((q) => q.ref)).size, `seed ${seed}`).toBe(all);
      const voices = new Set(heard(round).map((url) => url.split('/')[2]));
      expect(voices.size).toBeGreaterThan(1);
      expect(voices).not.toContain('m2');
      round.slice(1).forEach((item, i) => expect(heard([item]).filter((url) => heard([round[i]]).includes(url))).toEqual([]));
    }
  });

  it('asks first what was last answered wrong', async () => {
    const id = await drill(ok('f', 'm', 'f2'), ok('f', 'm', 'f2'));
    const { id: userId } = await getOrCreateUserByEmail(`sounds-${randomUUID()}@example.com`);
    const ref = `drill:${id}:which:kor-kór-kór`;
    await recordDrillAnswer(userId, ref, 'wrong');
    for (let n = 0; n < 5; n++) expect((await buildRound(id, userId, 1)).map((i) => i.ref)).toEqual([ref]);
  });

  it('offers a word to say only where its sound is judged, with confirmed clips, and never when that is off', async () => {
    const all = ok('f', 'm', 'f2');
    const word = (hu: string) => ({ hu, en: `en ${hu}` });
    const real = ['vowel-length', 'gy-ty-ny', 's-sz-zs-cs', 'consonant-length'].flatMap(
      (name) => parse(readFileSync(`content/drills/sounds-${name}.yaml`, 'utf8')).frames[0].pairs as typeof pairs
    );
    const id = await drill(all, all);
    for (const hu of new Set(real.flat().map((w) => w.hu)))
      for (const voice of ['f', 'm', 'f2']) {
        const [item] = await getDb().insert(reviewQueueItems).values({ kind: 'audio', ownerId: id, ref: `${voice}/${hu}`, hu, audioUrl: `/audio/${voice}/${hu}.mp3`, contentHash: randomUUID() }).returning();
        await getDb().insert(contentReviews).values({ itemId: item.id, contentHash: item.contentHash, hu, verdict: 'ok' });
      }
    const said = async () =>
      (await itemsOf(id, framesOf([...real, [word('kor'), word('kór')]] as typeof pairs))).flatMap(({ ref, say }) => {
        if (say) {
          expect(ref).toContain(':which:');
          for (const w of [say.word, say.other]) expect(w.url).toMatch(new RegExp(`^/audio/(f|m|f2)/${w.hu}\\.mp3$`));
        }
        return say ? [`${say.word.hu}>${say.other.hu}`] : [];
      });
    vi.stubEnv('PRON_BASE_URL', '');
    expect(await said()).toEqual([]);
    vi.stubEnv('PRON_BASE_URL', 'mock');
    const usual = await said();
    // Eight pairs e/é and five s/sz, both ways round. Nothing else: no other vowel, no gy or ny, and s against sz only.
    expect(usual).toHaveLength(2 * (8 + 5));
    expect(usual).toEqual(expect.arrayContaining(['fel>fél', 'fél>fel', 'kés>kész', 'kész>kés']));
    expect(usual.filter((o) => !/^(\S*)(?:[eé]|sz?)(\S*)>\1(?:[eé]|sz?)\2$/.test(o))).toEqual([]);

    // The list is the service's: with gy in it, gy is offered against each of its rivals, and never the rival itself.
    vi.stubEnv('PRON_BASE_URL', 'http://pron.test');
    vi.stubGlobal('fetch', async () => Response.json({ judged: { gy: ['g', 'd', 'ty', 'ny', 'j'] }, words: ['gy'], sentences: [] }));
    const withGy = await said();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    expect(withGy.sort()).toEqual('agy>ad agya>anya agya>atya agyag>anyag gyár>nyár gyomor>nyomor gyújt>nyújt hegy>hely lágy>lány légy>lény vágy>vád'.split(' ').sort());
  });

  it('needs three confirmed voices for each word', async () => {
    const two = await drill(ok('f', 'm', 'f2'), ok('f', 'm'));
    expect(await drillItems(two)).toEqual([]);
    expect(await drillItems(await drill({}, {}))).toEqual([]);
  });

  it('stops asking a pair when a confirmation is withdrawn, and still takes the answers of a round under way', async () => {
    const id = await drill(ok('f', 'm', 'f2'), ok('f', 'm', 'f2'));
    const { id: userId } = await getOrCreateUserByEmail(`sounds-${randomUUID()}@example.com`);
    const ref = `drill:${id}:which:kor-kór-kór`;
    expect(await recordDrillAnswer(userId, ref, 'correct')).toBe(true);
    const [clip] = await getDb().select().from(reviewQueueItems).where(eq(reviewQueueItems.ownerId, id)).limit(1);
    await getDb().update(contentReviews).set({ dismissedAt: new Date() }).where(eq(contentReviews.itemId, clip.id));
    expect(await drillItems(id)).toEqual([]);
    for (const end of ['which:kor-kór-kór', 'same:kor-kór-same', 'same:kor-kór-different'])
      expect(await recordDrillAnswer(userId, `drill:${id}:${end}`, 'correct'), end).toBe(true);
    // Never a question of this drill, clips or not.
    for (const end of ['which:kor-kór-same', 'same:kor-kór-kór', 'which:kór-kor-kór', 'which:hal-hall-hal', 'nope:kor-kór-kór', 'which'])
      expect(await recordDrillAnswer(userId, `drill:${id}:${end}`, 'correct'), end).toBe(false);
    await getDb().update(drills).set({ retiredAt: new Date() }).where(eq(drills.id, id));
    expect(await recordDrillAnswer(userId, ref, 'correct')).toBe(false);
  });

  it('is shown as being checked until something can be asked', async () => {
    const none = await drill({}, {});
    const listed = await listDrills(null);
    expect(listed.find((d) => d.id === none)).toMatchObject({ sounds: true, checking: true });
    expect(listed.find((d) => d.id === mixed)).toMatchObject({ sounds: true, checking: false });
    expect(listed.find((d) => d.id === 'drill-inessive')).toMatchObject({ sounds: false, checking: false });
    expect(await getDrill(none)).toMatchObject({ sounds: true });
  });

  it('credits a recording where it is played, and on the credits page', async () => {
    const id = await drill(ok('commons', 'f', 'm'), ok('f', 'm', 'f2'));
    for (let i = 0; i < 30; i++)
      for (const item of await itemsOf(id, frames)) {
        const recordings = heard([item]).filter((url) => url === '/audio/commons/kor.mp3').length;
        expect(item.credits ?? []).toEqual(Array(recordings).fill(credit));
      }
    expect((await recordingCredits()).find((r) => r.author === credit.author)).toMatchObject({ licence: 'CC BY-SA 3.0', words: [{ hu: 'kor', url: credit.url }] });
  });

  it('links the licence of a recording that was listed without its link', async () => {
    const id = await drill(ok('commons', 'f', 'm'), ok('f', 'm', 'f2'));
    const { licenceUrl: _, ...unlinked } = credit;
    const bare = framesOf([[{ ...pairs[0][0], credit: unlinked }, pairs[0][1]]] as typeof pairs);
    const shown = [];
    for (let i = 0; i < 30; i++) for (const item of await itemsOf(id, bare)) shown.push(...(item.credits ?? []));
    expect(shown.length).toBeGreaterThan(0);
    expect(shown[0].licenceUrl).toBe('https://creativecommons.org/licenses/by-sa/3.0/');
  });
});
