import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import pg from 'pg';
import { getDb } from '$lib/server/db';
import { contentReviews, reviewQueueItems, users } from '$lib/server/db/schema';
import { exportUserData } from '$lib/server/db/user-data';
import { deleteUserById, getOrCreateUserByEmail } from '$lib/server/auth/user-repo';
import { collector } from '../../../../scripts/content-strings.mjs';
import { syncReviewItems, wordingHash } from '../../../../scripts/review-items.mjs';
import { nextItem, recordReview, confirmedToday } from './queue';
import { confirmedShare, isVerified, verifiedOwners } from './status';
import { askAgain, coverage, flagged } from './coverage';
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

async function importLines(lines: string[], id = owner) {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const docs: Doc[] = [{ id, file: `content/A1/x/${id}.yaml`, level: 'A1', lines }];
    await syncReviewItems(client as never, [{ type, docs }], { contentDir: 'content', manifest: {} });
  } finally {
    await client.end();
  }
}

const rows = () => getDb().select().from(reviewQueueItems).where(eq(reviewQueueItems.kind, kind)).orderBy(reviewQueueItems.id);
const rowOf = async (hu: string) => (await rows()).find((r) => r.hu === hu && r.current)!;
const reviewer = () => getOrCreateUserByEmail(`reviewer-${randomUUID()}@example.com`);

describe.skipIf(!process.env.DATABASE_URL)('native review', () => {
  afterAll(async () => {
    await getDb().delete(reviewQueueItems).where(eq(reviewQueueItems.kind, kind));
  });

  it('queues sentences only, and keeps a confirmation with its wording', async () => {
    const { id } = await reviewer();
    await importLines([first, second]);
    expect((await rows()).map((r) => r.hu)).toEqual([first, second]);
    expect(await confirmedShare(kind, owner)).toBe(0);

    expect(await recordReview(id, { itemId: (await rowOf(first)).id, verdict: 'ok' })).toBe('saved');
    expect(await confirmedShare(kind, owner)).toBe(0.5);
    expect(await isVerified(kind, owner)).toBe(false);
    expect(await recordReview(id, { itemId: (await rowOf(second)).id, verdict: 'ok' })).toBe('saved');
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

    expect(await recordReview(id, { itemId: item.id, verdict: 'fix', correction: hu, note: ' ' })).toBe('empty');
    expect(await recordReview(id, { itemId: item.id, verdict: 'fix', note: 'a\0b' })).toBe('bad');
    expect(await recordReview(id, { itemId: item.id, verdict: 'fix', note: 'x'.repeat(4001) })).toBe('bad');
    expect(await recordReview(id, { itemId: item.id, verdict: 'maybe' })).toBe('bad');
    expect(await recordReview(id, { itemId: 2 ** 31, verdict: 'ok' })).toBe('no-item');
    expect(await recordReview(id, { itemId: item.id, verdict: 'fix', correction: 'Sziasztok!' })).toBe('saved');

    expect((await rowOf(hu)).hu).toBe(hu);
    expect(await isVerified(kind, owner)).toBe(false);
    expect(await nextItem([], [owner])).toBeNull();
    const mine = (await flagged()).find((f) => f.hu === hu)!;
    expect(mine).toMatchObject({ correction: 'Sziasztok!', note: null, places: [{ kind, ownerId: owner, ref: 'lines[0]' }] });
    expect((await coverage()).groups).toContainEqual({ kind, level: 'A1', items: 1, confirmed: 0, flagged: 1, remaining: 0 });

    await askAgain(mine.id);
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
    expect(await recordReview(id, { itemId: item.id, verdict: 'ok' })).toBe('no-item');
  });

  it('exports a reviewer’s answers, and keeps them without the reviewer when the account is deleted', async () => {
    const user = await reviewer();
    const hu = `Jó éjszakát, ${randomUUID()}!`;
    await importLines([hu]);
    await recordReview(user.id, { itemId: (await rowOf(hu)).id, verdict: 'ok' });
    expect((await exportUserData(user)).contentReviews).toEqual([expect.objectContaining({ hu, verdict: 'ok' })]);

    await deleteUserById(user.id);
    const kept = await getDb().select().from(contentReviews).where(eq(contentReviews.contentHash, wordingHash(hu)));
    expect(kept).toEqual([expect.objectContaining({ reviewerId: null, verdict: 'ok' })]);
    expect(await isVerified(kind, owner)).toBe(true);
  });

  it('gives the role to an account, and takes it away', async () => {
    const user = await reviewer();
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
