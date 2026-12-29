import { startApp } from './app';
import { test as base } from './test';

/** What the shared test stack has, and the choice of a language, which is off there as in production. */
export const WITH_LANGUAGES = { PUBLIC_FEATURES: `${process.env.PUBLIC_FEATURES ?? ''},languages` };

/** `test` on a copy of the app that offers languages, one for each worker. */
export const test = base.extend<object, { site: string }>({
  site: [
    async ({}, use) => {
      const { url, app } = await startApp(WITH_LANGUAGES);
      await use(url);
      app.kill();
    },
    { scope: 'worker' }
  ],
  baseURL: ({ site }, use) => use(site)
});
