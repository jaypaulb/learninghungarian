import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [sveltekit()],
  environments: {
    client: {
      build: {
        // Keep Vite 5's browser targets across the new Baseline defaults.
        target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
        rolldownOptions: {
          output: {
            // The framework in one file instead of a dozen tiny ones: every page needs it, and each
            // file counts against the request budget (e2e/helpers/perf.ts). App code stays split.
            // What the layout also uses is named here, or the chunk below would take it and pages
            // without Hungarian text would load the word code to get it. The small modules that every
            // page loads anyway (the layout's, and Meta) go with it for the same reason.
            // Tappable words travel with the audio button, which the same pages load, and add no
            // file of their own, and so does the headword's recording, which the popover and the word page
            // share, and the word list under a story and on an exam topic. The answer checker too: lessons and
            // the review page use it. The popover is left out: it loads at the first tap. The recorder too:
            // the speaking exercise reads its size limit, and the story reader loads the exercises.
            codeSplitting: {
              groups: [
                {
                  name: 'framework',
                  test: /node_modules\/(svelte|@sveltejs\/kit|esm-env)\/|vite\/preload-helper|env\/dynamic\/public|src\/lib\/(voice|features|analytics|account-marker|guest-progress|engine\/send-answer|offline\/\w+)\.ts|seo\/Meta\.svelte/
                },
                {
                  name: 'hungarian',
                  test: /src\/lib\/(word\/(HuText|WordList|KeyboardSwitch|keyboard|split|licence)|engine\/components\/AudioButton|engine\/validate|dictionary\/HeadwordAudio|speech\/record)/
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
