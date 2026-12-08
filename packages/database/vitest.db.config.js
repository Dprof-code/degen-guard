import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.itest.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
