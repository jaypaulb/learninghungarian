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
    globalSetup: 'scripts/test-content.mjs',
    // By default there is one per core. Several worktrees test at once, and the workers then starve each
    // other: with 23 a run was slower than with 6 (105 s, 67 s), and password hashing passed the time limit.
    maxWorkers: 6,
    minWorkers: 1
  }
}));
