import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import pg from 'pg';
import { getDb } from '#lib/server/db/index.ts';
import { contentReviews, reviewQueueItems, users } from '#lib/server/db/schema.ts';
import { exportUserData } from '#lib/server/db/user-data.ts';
import { deleteUserById, getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { collector } from '../../../../scripts/content-strings.mjs';
import { syncReviewItems, wordingHash } from '../../../../scripts/review-items.mjs';
import { nextItem, recordReview, confirmedToday, lockWording, undoReview, lastAnswer } from './queue';
import { confirmedShare, isVerified, verifiedOwners } from './status';
import { answered, askAgain, coverage, flagged, settle } from './coverage';
import { setRole } from './reviewers';
import { canReview } from './access';

/** A content type of this test's own, so that no other rows are touched. */
const kind = `test-${randomUUID()}`;
const owner = `owner-${randomUUID()}`;
type Doc = { id: string; file: string; level: string; lines: string[] };
const type = {
  name: kind,
  hungarianStrings: (docs: Doc[]) =>
    docs.flatMap((d) => {
      const c = collector(d.file);
      d.lines.forEach((line, i) => c.hu(line, `lines[${i}]`, 'teaching', { en: 'English' }));
      c.hu('rossz', 'wrong', 'option');
      c.en('The word kávé in English', 'note');
      return c.list;
    })
} as never;

/** Sentences no other run has, so that no earlier confirmation applies. */
const run = randomUUID();
const first = `Jó reggelt kívánok, ${run}.`;
const second = `Köszönöm szépen, ${run}.`;

async function importLines(lines: string[], id = owner, refused = false) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const docs = [{ id, file: `content/A1/x/${id}.yaml`, level: 'A1', lines, refused }];
    await syncReviewItems(client as never, [{ type, docs }], { contentDir: 'content', manifest: {} });
  } finally {
    await client.end();
  }
}

const rows = () => getDb().select().from(reviewQueueItems).where(eq(reviewQueueItems.kind, kind)).orderBy(reviewQueueItems.id);
const rowOf = async (hu: string) => (await rows()).find((r) => r.hu === hu && r.current)!;
async function reviewer() {
  const user = await getOrCreateUserByEmail(`reviewer-${randomUUID()}@example.com`);
  await setRole(user.email, 'reviewer');
  return user;
}
/** The state token a page showing this row now would carry. */
async function stateNow(hash: string) {
  const { rows } = await getDb().execute<{ state: string }>(
    sql`SELECT coalesce(max(id), 0) || '.' || count(dismissed_at) AS state FROM content_reviews WHERE content_hash = ${hash}`
  );
  return rows[0].state;
}
type Input = Parameters<typeof recordReview>[1];
async function answer(userId: string, input: Omit<Input, 'state'>) {
  const row = (await rows()).find((r) => r.id === input.itemId);
  return recordReview(userId, { ...input, state: row ? await stateNow(row.contentHash) : '0.0' });
}

describe.skipIf(!process.env.DATABASE_URL)('native review', () => {
  afterAll(async () => {
    await getDb().delete(reviewQueueItems).where(eq(reviewQueueItems.kind, kind));
  });

  it('takes a plain “no” for a clip, and gives a listener only clips', async () => {
    const { id } = await reviewer();
    const ownerId = `clips-${randomUUID()}`;
    const [clip] = await getDb()
      .insert(reviewQueueItems)
      .values({ kind: 'audio', ownerId, ref: 'f/kor', hu: 'kor', audioUrl: '/audio/f/x.mp3', contentHash: randomUUID() })
      .returning();
    await getDb().insert(reviewQueueItems).values({ kind, ownerId, ref: 'x', hu: 'kor', contentHash: randomUUID() });
    try {
      expect(await nextItem([], [ownerId], 'audio')).toMatchObject({ id: clip.id, kind: 'audio' });
      expect(await recordReview(id, { itemId: clip.id, state: '0.0', verdict: 'fix' })).toBe('saved');
      expect(await nextItem([], [ownerId], 'audio')).toBeNull();
      expect((await nextItem([], [ownerId]))?.kind).toBe(kind);
      expect((await flagged()).find((f) => f.hash === clip.contentHash)).toMatchObject({ correction: null, note: null, places: [{ kind: 'audio', ref: 'f/kor' }] });
      expect((await answered('kor', 1000)).find((a) => a.hash === clip.contentHash)).toMatchObject({ audioUrl: '/audio/f/x.mp3', verdict: 'fix' });
    } finally {
      await getDb().delete(reviewQueueItems).where(eq(reviewQueueItems.ownerId, ownerId));
    }
  });

  it('queues sentences only, and keeps a confirmation with its wording', async () => {
    const { id } = await reviewer();
    await importLines([first, second]);
    expect((await rows()).map((r) => r.hu)).toEqual([first, second]);
    expect(await confirmedShare(kind, owner)).toBe(0);

    expect(await answer(id, { itemId: (await rowOf(first)).id, verdict: 'ok' })).toBe('saved');
    expect(await confirmedShare(kind, owner)).toBe(0.5);
    expect(await isVerified(kind, owner)).toBe(false);
    expect(await answer(id, { itemId: (await rowOf(second)).id, verdict: 'ok' })).toBe('saved');
    expect(await isVerified(kind, owner)).toBe(true);
    expect(await verifiedOwners(kind)).toEqual(new Set([owner]));
    expect(await confirmedToday(id)).toBe(2);

    // Importing again, with the sentences moved and spaced differently, changes nothing.
    await importLines([second, `  ${first.replace(' ', '  ')}`]);
    expect(await isVerified(kind, owner)).toBe(true);

    // One letter: that sentence is new and unconfirmed, the other keeps its confirmation.
    const changed = first.replace('reggelt', 'reggelT');
    await importLines([changed, second]);
    expect(await confirmedShare(kind, owner)).toBe(0.5);
    expect(await isVerified(kind, owner)).toBe(false);
    expect((await nextItem([], [owner]))?.hu).toBe(changed);

    // Put back as it was, it is confirmed again.
    await importLines([first, second]);
    expect(await isVerified(kind, owner)).toBe(true);
  });

  it('does not call a page with no sentences verified', async () => {
    expect(await isVerified(kind, `none-${randomUUID()}`)).toBe(false);
  });

  it('takes a correction as a proposal, and can be asked again', async () => {
    const { id } = await reviewer();
    const hu = `Szia, ${randomUUID()}!`;
    await importLines([hu]);
    const item = await rowOf(hu);

    expect(await answer(id, { itemId: item.id, verdict: 'fix', correction: hu, note: ' ' })).toBe('empty');
    expect(await answer(id, { itemId: item.id, verdict: 'fix', note: 'a\0b' })).toBe('bad');
    expect(await answer(id, { itemId: item.id, verdict: 'fix', note: 'x'.repeat(4001) })).toBe('bad');
    expect(await answer(id, { itemId: item.id, verdict: 'maybe' })).toBe('bad');
    expect(await answer(id, { itemId: 2 ** 31, verdict: 'ok' })).toBe('no-item');
    expect(await answer(id, { itemId: item.id, verdict: 'fix', correction: 'Sziasztok!' })).toBe('saved');

    expect((await rowOf(hu)).hu).toBe(hu);
    expect(await isVerified(kind, owner)).toBe(false);
    expect(await nextItem([], [owner])).toBeNull();
    const mine = (await flagged()).find((f) => f.hu === hu)!;
    expect(mine).toMatchObject({ correction: 'Sziasztok!', note: null, places: [{ kind, ownerId: owner, ref: 'lines[0]' }] });
    expect((await coverage()).groups).toContainEqual({ kind, level: 'A1', items: 1, confirmed: 0, flagged: 1, remaining: 0 });

    // Answered again later, or from a page that did not know of it: the correction stays.
    expect(await recordReview(id, { itemId: item.id, state: '0.0', verdict: 'ok' })).toBe('stale');
    expect(await answer(id, { itemId: item.id, verdict: 'ok' })).toBe('saved');
    expect((await flagged()).some((f) => f.hu === hu)).toBe(true);

    // Two tabs: an answer given after the page was loaded is not set aside unseen.
    const shown = mine.state;
    expect(await answer(id, { itemId: item.id, verdict: 'fix', note: 'newer' })).toBe('saved');
    expect(await askAgain(mine.hash, shown)).toBe(false);
    expect((await flagged()).filter((f) => f.hu === hu)).toHaveLength(2);
    expect(await askAgain(mine.hash, (await flagged()).find((f) => f.hu === hu)!.state)).toBe(true);
    expect((await nextItem([], [owner]))?.hu).toBe(hu);
    expect((await flagged()).some((f) => f.hu === hu)).toBe(false);
    // Skipped: the queue passes over that wording.
    expect(await nextItem([item.id], [owner])).toBeNull();
  });

  it('refuses a row whose sentence has left the content', async () => {
    const { id } = await reviewer();
    const hu = `Viszlát, ${randomUUID()}!`;
    await importLines([hu]);
    const item = await rowOf(hu);
    await importLines([]);
    expect(await answer(id, { itemId: item.id, verdict: 'ok' })).toBe('no-item');
  });

  it('leaves the rows of a refused document with what is still published', async () => {
    const id = `refused-${run}`;
    const hu = `Jó éjszakát, ${run}.`;
    await importLines([hu], id);
    await importLines([`Jó napot, ${run}.`], id, true);
    expect((await rows()).filter((r) => r.ownerId === id).map((r) => [r.hu, r.current])).toEqual([[hu, true]]);
  });

  it('exports a reviewer’s answers, and keeps them without the reviewer when the account is deleted', async () => {
    const user = await reviewer();
    const hu = `Jó éjszakát, ${randomUUID()}!`;
    await importLines([hu]);
    const note = `write to me at ${user.email}`;
    expect(await answer(user.id, { itemId: (await rowOf(hu)).id, verdict: 'fix', correction: 'Jó estét!', note })).toBe('saved');
    expect((await exportUserData(user)).contentReviews).toEqual([expect.objectContaining({ hu, verdict: 'fix', note })]);

    await deleteUserById(user.id);
    const kept = await getDb().select().from(contentReviews).where(eq(contentReviews.contentHash, wordingHash(hu, 'English')));
    expect(kept).toEqual([expect.objectContaining({ reviewerId: null, verdict: 'fix', correction: 'Jó estét!', note: null })]);
    const { rows: named } = await getDb().execute(sql`SELECT 1 FROM content_reviews WHERE note = ${note}`);
    expect(named).toEqual([]);
  });

  it('withdraws only one’s own latest answer, and settles nothing', async () => {
    const [a, b] = [await reviewer(), await reviewer()];
    const hu = `Jó napot, ${randomUUID()}!`;
    await importLines([hu]);
    const item = await rowOf(hu);
    await answer(b.id, { itemId: item.id, verdict: 'fix', note: 'theirs' });
    await answer(a.id, { itemId: item.id, verdict: 'fix', note: 'older' });
    await answer(a.id, { itemId: item.id, verdict: 'fix', note: 'latest' });
    const mine = (await lastAnswer(a.id))!;
    expect(await undoReview(b.id, mine.id)).toBe('stale');
    expect(await undoReview(a.id, mine.id)).toBe('saved');
    // Nothing further back can be undone, and the older corrections are still open.
    expect(await lastAnswer(a.id)).toBeNull();
    expect(await undoReview(a.id, mine.id)).toBe('stale');
    const open = async () => (await flagged()).filter((f) => f.hu === hu).map((f) => f.note);
    expect(await open()).toEqual(['older', 'theirs']);
    const [withdrawn] = await getDb().select().from(contentReviews).where(eq(contentReviews.id, mine.id));
    expect(withdrawn).toMatchObject({ settledAt: null, dismissedAt: expect.any(Date) });
  });

  it('lets a confirmed sentence be asked again', async () => {
    const { id } = await reviewer();
    const hu = `Jó reggelt, ${randomUUID()}!`;
    await importLines([hu]);
    const item = await rowOf(hu);
    expect(await answer(id, { itemId: item.id, verdict: 'ok' })).toBe('saved');
    const shown = (await answered(hu))[0];
    expect(shown).toMatchObject({ hu, verdict: 'ok' });
    expect(await askAgain(item.contentHash, shown.state)).toBe(true);
    expect(await answered(hu)).toEqual([]);
  });

  it('settles a correction without changing the answer', async () => {
    const { id } = await reviewer();
    const hu = `Szép napot, ${randomUUID()}!`;
    await importLines([hu]);
    await answer(id, { itemId: (await rowOf(hu)).id, verdict: 'fix', note: 'n' });
    // The sentence leaves the content: the correction stays until it is settled.
    await importLines([]);
    const mine = (await flagged()).find((f) => f.hu === hu)!;
    expect(mine.places).toEqual([]);
    await settle(mine.id);
    expect((await flagged()).some((f) => f.hu === hu)).toBe(false);
  });

  it('confirms a sentence together with its translation', () => {
    expect(wordingHash('Jó nap', 'Good day')).not.toBe(wordingHash('Jó nap', 'Good afternoon'));
    expect(wordingHash('Jó nap', null)).toBe(wordingHash('Jó nap'));
  });

  it('refuses a write that was on its way when the role was taken away', async () => {
    const user = await reviewer();
    const hu = `Jó hétvégét, ${randomUUID()}!`;
    await importLines([hu]);
    const item = await rowOf(hu);
    let writing!: Promise<unknown>;
    // The request is held at the wording's lock, the role goes, and only then may it continue.
    await getDb().transaction(async (tx) => {
      await lockWording(tx, item.contentHash);
      writing = recordReview(user.id, { itemId: item.id, state: '0.0', verdict: 'ok' });
      await new Promise((resolve) => setTimeout(resolve, 200));
      await setRole(user.email, 'learner');
    });
    expect(await writing).toBe('forbidden');
    expect(await getDb().select().from(contentReviews).where(eq(contentReviews.contentHash, item.contentHash))).toEqual([]);
  });

  it('gives the role to an account, and takes it away', async () => {
    const user = await getOrCreateUserByEmail(`role-${randomUUID()}@example.com`);
    const role = async () => (await getDb().select().from(users).where(inArray(users.id, [user.id])))[0];
    expect(canReview(await role())).toBe(false);
    expect(await setRole(` ${user.email.toUpperCase()} `, 'reviewer')).toBe(true);
    expect(canReview(await role())).toBe(true);
    expect(await setRole(user.email, 'learner')).toBe(true);
    expect(canReview(await role())).toBe(false);
    expect(await setRole(`nobody-${randomUUID()}@example.com`, 'reviewer')).toBe(false);
    await expect(getDb().execute(sql`UPDATE users SET role = 'admin' WHERE id = ${user.id}`)).rejects.toThrow();
  });
});
