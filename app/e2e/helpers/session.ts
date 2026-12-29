import { createHmac } from 'node:crypto';
import type { Page } from '@playwright/test';
import pg from 'pg';

/**
 * Makes the Today session of this tab one that the server started so many minutes ago, with the learner at
 * work since. With `behind`, all of it, and the page's idea of the time, is that many minutes further back.
 */
export async function startedEarlier(page: Page, minutes: number, behind = 0) {
  const session = await page.evaluate(() => JSON.parse(sessionStorage.getItem('lh.session.2')!));
  const back = behind * 60_000;
  const from = session.segments[0][0] - minutes * 60_000 - back;
  session.segments = [[from, session.segments.at(-1)[1] - back]];
  session.offset -= back;
  // Only the server can say when a session started, so this signs as it does (server/auth/signed-time.ts).
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const { rows } = await db.query("SELECT value FROM app_meta WHERE key = 'signing_secret'");
  await db.end();
  session.start = `${from}.${createHmac('sha256', rows[0].value).update(`session:${session.userId}:${from}`).digest('base64url')}`;
  await page.evaluate((s) => {
    sessionStorage.setItem('lh.session.2', JSON.stringify(s));
    Storage.prototype.setItem = () => {}; // the page saves its own copy as it closes
  }, session);
  await page.reload();
}
