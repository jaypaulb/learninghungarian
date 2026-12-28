import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [sveltekit()],
  build: {
    rollupOptions: {
      output: isSsrBuild
        ? {}
        : {
            // The framework in one file instead of a dozen tiny ones: every page needs it, and each
            // file counts against the request budget (e2e/helpers/perf.ts). App code stays split.
            // Tappable words travel with the audio button, which the same pages load, and add no
            // file of their own. The popover is left out: it loads at the first tap.
            manualChunks: (id: string) =>
              /node_modules\/(svelte|@sveltejs\/kit|esm-env)\//.test(id)
                ? 'framework'
                : /src\/lib\/(word\/(HuText|KeyboardSwitch|keyboard|split)|engine\/components\/AudioButton)/.test(id)
                  ? 'hungarian'
                  : undefined
          }
    }
  },
  test: {
    include: ['src/**/*.{test,spec}.{js,ts}']
  }
}));
