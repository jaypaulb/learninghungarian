import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { deleteUserById } from '$lib/server/auth/user-repo';
import { endSessionCookie } from '$lib/server/auth/session';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.user) throw redirect(303, '/login');
  const { id, email, displayName, createdAt } = locals.user;
  return { user: { id, email, displayName, createdAt: createdAt.toISOString() } };
};

export const actions: Actions = {
  // GDPR right to erasure: the account, its progress and its sessions are removed.
  delete: async ({ locals, cookies }) => {
    if (!locals.user) throw error(401, 'Not signed in');
    await deleteUserById(locals.user.id); // sessions cascade
    endSessionCookie(cookies);
    throw redirect(303, '/');
  }
};
