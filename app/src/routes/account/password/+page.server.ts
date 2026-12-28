import { fail, redirect, type Cookies } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';
import { getDb } from '$lib/server/db';
import { sessions, users, type User } from '$lib/server/db/schema';
import { passwordError } from '$lib/server/auth/credentials';
import { endNewPassword, maySetNewPassword } from '$lib/server/auth/new-password';
import { hashPassword } from '$lib/server/auth/password';
import { createSession } from '$lib/server/auth/session';

/** Only straight after a recovery code. */
async function recovered(user: User | null, cookies: Cookies): Promise<User> {
  if (!user) throw redirect(303, '/login');
  if (!(await maySetNewPassword(user.id, cookies))) throw redirect(303, '/account');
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
    await getDb().transaction(async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id));
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
    });
    endNewPassword(cookies);
    await createSession(user.id, cookies);
    throw redirect(303, '/account');
  }
};
