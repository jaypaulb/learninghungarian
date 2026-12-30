import { error } from '@sveltejs/kit';
import { asc, eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { ownerChecks } from '#lib/server/db/schema.ts';
import { requireAdmin } from '#lib/server/reviews/access.ts';

/** As long as a note may be. */
const MAX_NOTE = 2000;

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals.user);
  const rows = await getDb().select().from(ownerChecks).orderBy(asc(ownerChecks.position), asc(ownerChecks.id));
  const checks = rows.map(({ answeredAt, link, ...row }) => ({
    ...row,
    // Nothing but a page of the site or an https address becomes a link.
    link: link && /^(\/(?!\/)|https:\/\/)/.test(link) ? link : null,
    answeredAt: answeredAt?.toISOString() ?? null
  }));
  // A section stands where its first row does.
  const sections = [...Map.groupBy(checks, (c) => c.section)].map(([name, list]) => ({ name, checks: list }));
  return { sections, maxNote: MAX_NOTE };
};

export const actions: Actions = {
  answer: async ({ locals, request }) => {
    requireAdmin(locals.user);
    const form = await request.formData();
    const answer = String(form.get('answer') ?? '');
    // Empty is Enter in the note field: the note is saved and the answer stays as it is.
    if (answer !== 'y' && answer !== 'n' && answer !== '') throw error(400, 'bad form');
    const note = String(form.get('note') ?? '').trim().slice(0, MAX_NOTE);
    const changed = await getDb()
      .update(ownerChecks)
      .set(answer ? { answer, note, answeredAt: new Date() } : { note })
      .where(eq(ownerChecks.id, String(form.get('id') ?? '')))
      .returning({ id: ownerChecks.id });
    if (!changed.length) throw error(404, 'No such check');
  }
};
