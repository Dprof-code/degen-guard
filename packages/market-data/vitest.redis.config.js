import { defineConfig } from 'vitest/config';

// Needs the local Redis from infrastructure/docker/compose.local.yml.
export default defineConfig({
  test: { include: ['test/**/*.itest.ts'], testTimeout: 30_000 },
});
