import nodemailer from 'nodemailer';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getOrCreateUserByEmail } from '#lib/server/auth/user-repo.ts';
import { getDb } from '#lib/server/db/index.ts';
import { feedback } from '#lib/server/db/schema.ts';
import { resolveFeedback } from './outcome';
import { submitFeedback } from './submit';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// Requires DATABASE_URL pointing at a running, migrated Postgres.
describe.skipIf(!process.env.DATABASE_URL)('resolveFeedback when the mail fails', () => {
  it('keeps the decision, says who to write to, and logs no password', async () => {
    const password = 'not-a-real-password';
    vi.stubEnv('SMTP_PASS', password);
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: async () => {
        throw Object.assign(new Error(`535 rejected ${password}`), { code: 'EAUTH', responseCode: 535 });
      }
    } as never);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = await getOrCreateUserByEmail(`outcome-${Date.now()}@example.com`);
    const { id } = await submitFeedback({ userId: user.id, message: 'A fix.', consentContact: true });

    expect(await resolveFeedback(id, 'accepted', '')).toEqual({ notified: false, unsentTo: user.email });
    const [row] = await getDb().select().from(feedback).where(eq(feedback.id, id));
    expect(row.status).toBe('accepted');
    expect(log.mock.calls).toEqual([[`[outcome-email:failed] to=${user.email} code=EAUTH responseCode=535`]]);
  });
});
