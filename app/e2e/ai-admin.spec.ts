import { test, expect } from './helpers/test';
import { fixedDate } from './helpers/fixed-date';
import { expectNoA11yViolations } from './helpers/a11y';
import { ADMIN_EMAIL } from './helpers/admin';
import { startApp } from './helpers/app';
import { shots } from './helpers/screens';

const as = (email: string) => ({ 'X-Forwarded-User': email });
const learner = () => `ai-${crypto.randomUUID()}@example.com`;

test('with a cap of zero and a hosted route, the tutor shows the notice and answers 503', async ({ browser }) => {
  const site = await startApp({
    AI_PROVIDER: undefined,
    ANTHROPIC_API_KEY: 'fake-key-never-sent',
    AI_ROUTES: undefined,
    AI_MODEL: undefined,
    AI_MONTHLY_BUDGET_USD: '0'
  });
  try {
    const context = await browser.newContext({ baseURL: site.url, extraHTTPHeaders: as(learner()) });
    const page = await context.newPage();
    await page.goto(`${site.url}/tutor`);
    await expect(page.getByTestId('tutor-unavailable')).toBeVisible();
    const res = await page.request.post(`${site.url}/api/tutor`, {
      headers: { Origin: site.url },
      data: { history: [{ role: 'user', content: 'Szia!' }] }
    });
    expect(res.status()).toBe(503);
    expect(await res.json()).toEqual({ error: 'ai_unavailable' });
    await context.close();
  } finally {
    site.app.kill();
  }
});

test('the administrator sees the month’s cap, spending and calls', { tag: '@a11y' }, async ({ browser }) => {
  // The mock with made-up prices: nothing is paid for.
  const site = await startApp({
    ...fixedDate,
    ADMIN_EMAILS: ADMIN_EMAIL,
    AI_ROUTES: JSON.stringify({
      tutor_chat: { provider: 'mock' },
      explain_mistake: 'none',
      writing_feedback: 'none',
      conversation_turn: 'none',
      exam_scoring: 'none'
    }),
    AI_PRICES: JSON.stringify({ mock: { inPerMTok: 20, outPerMTok: 100 } }),
    AI_MONTHLY_BUDGET_USD: '5'
  });
  try {
    const visit = async (email: string) => {
      const context = await browser.newContext({ extraHTTPHeaders: as(email) });
      return { context, page: await context.newPage() };
    };
    const other = await visit(learner());
    const reply = await other.page.request.post(`${site.url}/api/tutor`, {
      headers: { Origin: site.url },
      data: { history: [{ role: 'user', content: 'Szia!' }] }
    });
    expect(reply.status()).toBe(200);
    expect((await other.page.goto(`${site.url}/admin/ai`))?.status()).toBe(403);
    await other.context.close();

    const admin = await visit(ADMIN_EMAIL);
    await admin.page.goto(`${site.url}/admin/ai`);
    await expect(admin.page.getByTestId('ai-cap')).toHaveText('$5.0000');
    await expect(admin.page.getByTestId('ai-spent')).not.toHaveText('$0.0000');
    const row = admin.page.getByTestId('ai-job-tutor_chat');
    await expect(row).toContainText('mock · mock');
    await expect(row.getByRole('cell').last()).not.toHaveText('0');
    await expect(admin.page.getByTestId('ai-job-exam_scoring')).toContainText('none (off)');
    await shots(admin.page, 'G14', 'admin-ai');
    for (const width of [390, 1280]) {
      await admin.page.setViewportSize({ width, height: 844 });
      await expectNoA11yViolations(admin.page);
    }
    await admin.context.close();
  } finally {
    site.app.kill();
  }
});
