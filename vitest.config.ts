import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['scripts/**/*.test.ts', 'packages/*/src/**/*.test.{ts,tsx}'],
          exclude: ['**/node_modules/**', '**/*.browser.test.ts', '**/*.ffmpeg.test.ts'],
        },
      },
      {
        // Real Chrome and ffmpeg: one file at a time, so a small machine runs one browser.
        test: {
          name: 'browser',
          include: [
            'packages/*/src/**/*.{browser,ffmpeg}.test.ts',
            'examples/**/*.browser.test.ts',
          ],
          exclude: ['**/node_modules/**'],
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 180_000,
        },
      },
    ],
  },
});
