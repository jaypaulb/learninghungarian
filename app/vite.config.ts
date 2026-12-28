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
            manualChunks: (id: string) =>
              /node_modules\/(svelte|@sveltejs\/kit|esm-env)\//.test(id) ? 'framework' : undefined
          }
    }
  },
  test: {
    include: ['src/**/*.{test,spec}.{js,ts}'],
    globalSetup: 'scripts/test-content.mjs'
  }
}));
