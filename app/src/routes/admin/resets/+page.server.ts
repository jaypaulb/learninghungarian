import { error } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { passkeys, passwordResets, recoveryCodes, sessions, users, webauthnChallenges } from '#lib/server/db/schema.ts';
import { hashPassword } from '#lib/server/auth/password.ts';
import { isAdminEmail } from '#lib/server/feedback/admin.ts';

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
    const handled = { handledAt: new Date() };
    if (!user) {
      await db.update(passwordResets).set(handled).where(eq(passwordResets.id, id));
      return { email: req.email, none: true as const };
    }
    const password = randomBytes(9).toString('base64url');
    const passwordHash = await hashPassword(password);
    // Every other way in goes too, or whoever had added one would keep it. The user's row comes first:
    // it is the lock that sign-ins and changes under way wait for (auth/session.ts).
    await db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id));
      await tx.delete(passkeys).where(eq(passkeys.userId, user.id));
      await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, user.id));
      await tx.delete(webauthnChallenges).where(eq(webauthnChallenges.userId, user.id));
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
      await tx.update(passwordResets).set(handled).where(eq(passwordResets.id, id));
    });
    return { email: req.email, password };
  },
  dismiss: async ({ locals, request }) => {
    requireAdmin(locals.user);
    const id = String((await request.formData()).get('id') ?? '');
    await getDb().update(passwordResets).set({ handledAt: new Date() }).where(eq(passwordResets.id, id));
  }
};
