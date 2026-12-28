import type { Page } from '@playwright/test';

/** Makes the Today session of this tab one that began so many minutes ago, with the learner at work since. */
export const startedEarlier = async (page: Page, minutes: number) => {
  await page.evaluate((ms) => {
    const session = JSON.parse(sessionStorage.getItem('lh.session')!);
    session.segments = [[session.segments[0][0] - ms, session.segments.at(-1)[1]]];
    sessionStorage.setItem('lh.session', JSON.stringify(session));
    Storage.prototype.setItem = () => {}; // the page saves its own copy as it closes
  }, minutes * 60_000);
  await page.reload();
};
