import type { ChildProcess } from 'node:child_process';
import { test, expect, waitForHydration } from './helpers/test';
import { ADMIN_EMAIL } from './helpers/admin';
import { startApp } from './helpers/app';
import { expectNoA11yViolations } from './helpers/a11y';
import { shots } from './helpers/screens';

// Its own server: a mail password is set, and the mail server is a closed port, so every send fails here.
let url: string;
let app: ChildProcess;

test.beforeAll(async () => {
  ({ url, app } = await startApp({
    ADMIN_EMAILS: ADMIN_EMAIL,
    SMTP_PASS: 'not-a-real-password',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '1'
  }));
});
test.afterAll(() => void app?.kill());

test('a failed outcome email says the decision is saved and who to write to @a11y', async ({ browser }) => {
  const learner = `e2e-mail-${crypto.randomUUID()}@example.com`;
  const message = `Suggestion whose email fails ${Date.now()}.`;
  const learnerCtx = await browser.newContext({ baseURL: url, extraHTTPHeaders: { 'X-Forwarded-User': learner } });
  const lp = await learnerCtx.newPage();
  await lp.goto('/learn/a1-greetings');
  await waitForHydration(lp);
  await lp.getByRole('button', { name: /Suggest a correction/ }).click();
  await lp.getByLabel(/What's wrong/).fill(message);
  await lp.getByRole('checkbox').check();
  await lp.getByRole('button', { name: 'Send' }).click();
  await expect(lp.getByTestId('feedback-sent')).toBeVisible();
  await learnerCtx.close();

  const adminCtx = await browser.newContext({ baseURL: url, extraHTTPHeaders: { 'X-Forwarded-User': ADMIN_EMAIL } });
  const page = await adminCtx.newPage();
  await page.goto('/admin/feedback');
  await waitForHydration(page);
  const row = page.getByTestId('feedback-row').filter({ hasText: message });
  await row.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByRole('alert')).toContainText(`Saved as accepted, but the email could not be sent. Please write to ${learner}`);
  await expect(row).toContainText('accepted');
  await expectNoA11yViolations(page);
  await shots(page, 'issue-254', 'email-not-sent');
  await adminCtx.close();
});
