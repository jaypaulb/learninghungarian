import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { readdirSync, readFileSync } from 'node:fs';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import { parse } from 'yaml';
import { interfaceTexts } from './scripts/i18n.mjs';

const browserTargets = ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'];
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
/** What the service worker says without a connection, by language: only the texts of that one file. */
const fallbackMessages = Object.fromEntries(
  readdirSync(new URL('i18n', import.meta.url)).map((lang) => {
    const { strings } = parse(read(`i18n/${lang}/interface.yaml`));
    return [lang, Object.fromEntries(interfaceTexts(read('src/lib/offline/fallback.ts')).flatMap((en) => (strings[en] ? [[en, strings[en]]] : [])))];
  })
);

let workerEnvFound = false;

export default defineConfig({
  plugins: [sveltekit({
    adapter: adapter(),
    preprocess: vitePreprocess(),
    version: { pollInterval: 0 },
    // Let browsers start fetching styles and scripts before parsing the page, as in Kit 2.
    output: { linkHeaderPreload: true },
    // Offline.svelte registers it after the page loads.
    serviceWorker: { register: false }
  }), {
    // Kit injects a module import even though this worker needs no public runtime settings.
    name: 'classic-service-worker',
    applyToEnvironment: (environment) => environment.name === 'serviceWorker',
    buildStart() {
      workerEnvFound = false;
    },
    transform(code, id) {
      if (!id.endsWith('/env/service-worker.js')) return;
      const statement = "import { env } from '/_app/env.js';";
      if (!code.includes(statement)) this.error('Classic service worker: Kit changed the runtime env import in ' + id);
      workerEnvFound = true;
      return code.replace(statement, 'const env = {};');
    },
    generateBundle() {
      if (!workerEnvFound) this.error('Classic service worker: Kit did not supply the expected env/service-worker.js module');
    }
  }],
  define: { FALLBACK_MESSAGES: JSON.stringify(fallbackMessages) },
  environments: {
    serviceWorker: { build: { target: browserTargets } },
    client: {
      build: {
        // Keep Vite 5's browser targets across the new Baseline defaults.
        target: browserTargets,
        rolldownOptions: {
          output: {
            // The framework in one file instead of a dozen tiny ones: every page needs it, and each
            // file counts against the request budget (e2e/helpers/perf.ts). App code stays split.
            // What the layout also uses is named here, or the chunk below would take it and pages
            // without Hungarian text would load the word code to get it. The small modules that every
            // page loads anyway (the layout's, and Meta) go with it for the same reason, and so do the two
            // tiny ones for text of the course (Endings, InEnglish), which pages with and without Hungarian load.
            // Tappable words travel with the audio button, which the same pages load, and add no
            // file of their own, and so does the headword's recording, which the popover and the word page
            // share, and the word list under a story and on an exam topic. The answer checker too: lessons and
            // the review page use it. The popover is left out: it loads at the first tap. The recorder too:
            // the speaking exercise reads its size limit, and the story reader loads the exercises.
            // Bundle the play icon and grade buttons here too: Firefox can request both site icons twice with Link preloads.
            codeSplitting: {
              groups: [
                // Kit sets the payload before dynamically importing the client runtime.
                { name: 'payload', test: /@sveltejs\/kit\/src\/runtime\/client\/payload\.js$|vite\/preload-helper|rolldown\/runtime\.js$/, priority: 1 },
                {
                  name: 'framework',
                  test: /node_modules\/(svelte|esm-env)\/|@sveltejs\/kit\/src\/runtime\/client\/client-entry\.js$|env\/public|src\/lib\/(voice|features|i18n|translator|analytics|account-marker|guest-progress|engine\/send-answer|offline\/\w+)\.ts|seo\/Meta\.svelte|content\/(Endings|InEnglish)\.svelte/
                },
                // A step name is always rendered with its formatter.
                { name: 'session', test: /src\/lib\/session\/(session\.ts|StepName\.svelte)$/ },
                {
                  name: 'hungarian',
                  test: /src\/lib\/(word\/(HuText|WordList|KeyboardSwitch|keyboard|split|licence|entry)|read\/PlayIcon|engine\/components\/(AudioButton|GradeButtons)|engine\/validate|dictionary\/HeadwordAudio|speech\/record)/
                }
              ]
            }
          }
        }
      }
    }
  },
  test: {
    include: ['src/**/*.{test,spec}.{js,ts}'],
    globalSetup: ['scripts/test-temp.mjs', 'scripts/test-content.mjs'],
    // By default there is one per core. Several worktrees test at once, and the workers then starve each
    // other: with 23 a run was slower than with 6 (105 s, 67 s), and password hashing passed the time limit.
    maxWorkers: 6
  }
});
