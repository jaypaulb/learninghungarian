import { error } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { getDb } from '$lib/server/db';
import { passwordResets, sessions, users } from '$lib/server/db/schema';
import { hashPassword } from '$lib/server/auth/password';
import { isAdminEmail } from '$lib/server/feedback/admin';

function requireAdmin(user: { email: string } | null) {
  if (!user || !isAdminEmail(user.email)) throw error(403, 'Admins only');
}

export const load: PageServerLoad = async ({ locals }) => {
  requireAdmin(locals.user);
  const rows = await getDb().select().from(passwordResets).orderBy(desc(passwordResets.createdAt)).limit(100);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      email: r.email,
      createdAt: r.createdAt.toISOString(),
      handled: r.handledAt !== null
    }))
  };
};

export const actions: Actions = {
  // Sets a random password and shows it once. It is not stored anywhere in clear text.
  reset: async ({ locals, request }) => {
    requireAdmin(locals.user);
    const id = String((await request.formData()).get('id') ?? '');
    const db = getDb();
    const req = (await db.select().from(passwordResets).where(eq(passwordResets.id, id)))[0];
    if (!req) throw error(404, 'No such request');
    const user = (await db.select().from(users).where(eq(users.email, req.email)))[0];
    await db.update(passwordResets).set({ handledAt: new Date() }).where(eq(passwordResets.id, id));
    if (!user) return { email: req.email, none: true as const };
    const password = randomBytes(9).toString('base64url');
    await db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, user.id));
    await db.delete(sessions).where(eq(sessions.userId, user.id));
    return { email: req.email, password };
  },
  dismiss: async ({ locals, request }) => {
    requireAdmin(locals.user);
    const id = String((await request.formData()).get('id') ?? '');
    await getDb().update(passwordResets).set({ handledAt: new Date() }).where(eq(passwordResets.id, id));
  }
};
