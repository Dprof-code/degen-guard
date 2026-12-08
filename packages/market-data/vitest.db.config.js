import { defineConfig } from 'vitest/config';

// Needs the local Postgres from infrastructure/docker/compose.local.yml.
export default defineConfig({
  test: { include: ['test/**/*.dbtest.ts'], testTimeout: 30_000, hookTimeout: 120_000 },
});
