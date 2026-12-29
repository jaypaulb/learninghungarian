import { fail } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import type { Actions } from './$types';
import { getDb } from '#lib/server/db/index.ts';
import { passwordResets } from '#lib/server/db/schema.ts';
import { cleanEmail, emailError } from '#lib/server/auth/credentials.ts';
import { tooMany, record } from '#lib/server/auth/rate-limit.ts';

export const actions: Actions = {
  default: async ({ request, getClientAddress }) => {
    const email = cleanEmail((await request.formData()).get('email'));
    const bad = emailError(email);
    if (bad) return fail(400, { email, error: bad });
    const ipKey = `forgot:${getClientAddress()}`;
    if (tooMany(ipKey, 5, 60 * 60_000)) return fail(429, { email, error: 'Too many requests from here. Try again in an hour.' });
    record(ipKey);
    const db = getDb();
    const open = await db
      .select({ id: passwordResets.id })
      .from(passwordResets)
      .where(and(eq(passwordResets.email, email), isNull(passwordResets.handledAt)));
    if (!open.length) await db.insert(passwordResets).values({ email });
    // Same answer whether or not the account exists, so this cannot be used to probe for emails.
    return { sent: true, email };
  }
};
