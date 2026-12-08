import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // A cold first load of a large dependency can exceed the 5 s default.
    testTimeout: 20_000,
    exclude: [...configDefaults.exclude, '**/dist/**'],
  },
});
