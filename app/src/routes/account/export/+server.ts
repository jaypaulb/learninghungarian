import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exportUserData } from '#lib/server/db/user-data.ts';

/**
 * GDPR data portability: everything we hold about the requesting user,
 * as a JSON download. The sections come from the list in user-data.ts;
 * add new tables there, not here.
 */
export const GET: RequestHandler = async ({ locals }) => {
  if (!locals.user) throw error(401, 'Not signed in');
  const body = {
    exportedAt: new Date().toISOString(),
    user: { id: locals.user.id, email: locals.user.email, displayName: locals.user.displayName, role: locals.user.role, createdAt: locals.user.createdAt },
    ...(await exportUserData(locals.user))
  };
  return json(body, {
    headers: { 'Content-Disposition': 'attachment; filename="my-data-magyarul-nyolc-cc.json"' }
  });
};
