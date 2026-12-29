import { fail, redirect, type Cookies } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { sessions, users, type User } from '#lib/server/db/schema.ts';
import { passwordError } from '#lib/server/auth/credentials.ts';
import { hashPassword } from '#lib/server/auth/password.ts';
import { createSession, endProof, hasProof, withLiveSession } from '#lib/server/auth/session.ts';

/** Only straight after a recovery code, in the session that it started. */
async function recovered(user: User | null, cookies: Cookies): Promise<User> {
  if (!user) throw redirect(303, '/login');
  if (!(await hasProof('new_password', cookies))) throw redirect(303, '/account');
  return user;
}

export const load: PageServerLoad = async ({ locals, cookies }) => {
  const { email } = await recovered(locals.user, cookies);
  return { email };
};

export const actions: Actions = {
  default: async ({ locals, cookies, request }) => {
    const user = await recovered(locals.user, cookies);
    const password = String((await request.formData()).get('password') ?? '');
    const bad = passwordError(password);
    if (bad) return fail(400, { error: bad });
    const passwordHash = await hashPassword(password);
    // Signs out every other browser, as the admin's reset does.
    const saved = await withLiveSession(user.id, cookies, async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id));
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
      return true;
    });
    endProof('new_password', cookies);
    const signedIn = saved && (await createSession(user.id, cookies, (now) => now.passwordHash === passwordHash));
    throw redirect(303, signedIn ? '/account' : '/login');
  }
};
