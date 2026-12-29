import { readFileSync } from 'node:fs';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { useOwnDatabase } from '#lib/server/db/own-database.ts';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { contentTypes } from '../../../../scripts/content-types.mjs';
import { syncReviewItems } from '../../../../scripts/review-items.mjs';
import { parseUsual, placeForms, USUAL_FILE } from '../../../../scripts/dict/usual.mjs';
import { proposedUsual } from '../../../../scripts/dict/review-usual.mjs';
import { lastAnswer, nextItem, recordReview, undoReview } from './queue';
import { coverage } from './coverage';
import { setRole } from './reviewers';

describe.skipIf(!process.env.DATABASE_URL)('usual forms', () => {
  useOwnDatabase('usual');

  it('exports only live corrections for the exact pair shown, ready for the next dictionary import', async () => {
    const client = new pg.Client(process.env.DATABASE_URL);
    await client.connect();
    try {
      const type = contentTypes.find((t) => t.name === 'wordlists')!;
      const text = readFileSync(USUAL_FILE, 'utf8');
      const usual = parseUsual(text).filter((r) => r.source === 'frequency').slice(0, 3);
      const sync = () => syncReviewItems(client as never, [{ type, docs: { usual } }], { contentDir: 'content', manifest: {} });
      await sync();
      const user = await getOrCreateUserByEmail(`forms-${crypto.randomUUID()}@example.com`);
      await setRole(user.email, 'reviewer');
      const next = () => nextItem([], undefined, 'usual');
      const answer = async (verdict: string) => {
        const { id, state } = (await next())!;
        return recordReview(user.id, { itemId: id, state, verdict, correction: 'untrusted' });
      };
      expect(await answer('fix')).toBe('bad');
      expect(await answer('ok')).toBe('saved');
      expect(await answer('Other order')).toBe('saved');
      const review = await lastAnswer(user.id);
      expect(await answer('Both equally usual')).toBe('saved');
      await sync();
      expect(await next()).toBeNull();
      expect((await coverage()).usual).toEqual({ items: 3, confirmed: 1, flagged: 2, remaining: 0 });
      const proposal = await proposedUsual(client, text);
      expect(proposal).toContain(`# Native review ${review!.id}:`);
      expect(proposal).toContain('Both equally usual');
      const rows = parseUsual(proposal);
      for (const [i, row] of usual.entries()) {
        const found = rows.find((r) => r.lemma === row.lemma && r.pos === row.pos && r.tags === row.tags)!;
        expect(found.source).toBe(i ? 'review' : 'frequency');
        const cell = row.forms.map((form) => ({ form, tags: row.tags.split(',') }));
        expect(placeForms(cell, [found]).map((f) => f.form)).toEqual(i === 1 ? row.forms.toReversed() : row.forms);
      }
      expect(await undoReview(user.id, (await lastAnswer(user.id))!.id)).toBe('saved');
      expect(await proposedUsual(client, text)).not.toContain('Both equally usual');
      const undone = (await next())!;
      const before = usual[1].forms.join(' ');
      usual[1].forms.reverse();
      const changed = text.replace(before, usual[1].forms.join(' '));
      await expect(proposedUsual(client, changed)).rejects.toThrow('differ');
      await sync();
      expect((await nextItem([undone.id]))?.hu).toContain(usual[1].forms.join(' → '));
      expect(await proposedUsual(client, text)).toBe(text);
    } finally {
      await client.end();
    }
  });
});
