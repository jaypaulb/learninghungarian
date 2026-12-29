import { error } from '@sveltejs/kit';
import { isAdminEmail } from '#lib/server/feedback/admin.ts';
import type { User } from '#lib/server/db/schema.ts';

// `user` is the row read from the database for this request (auth/resolve-user.ts), never anything
// the browser sends, so a role that is taken away is gone with the next request.

export const canReview = (user: User | null) => !!user && (user.role === 'reviewer' || isAdminEmail(user.email));

export function requireReviewer(user: User | null): User {
  if (!canReview(user)) throw error(403, 'Reviewers only');
  return user!;
}

export function requireAdmin(user: User | null): User {
  if (!user || !isAdminEmail(user.email)) throw error(403, 'Admins only');
  return user;
}
