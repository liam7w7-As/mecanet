import { defineConfig } from 'vitest/config';

// Deliberately excludes the shared DB globalSetup/setupFiles, which truncate unithor_test.
export default defineConfig({
  test: {
    include: [
      'src/routes/__tests__/rental-configuration.routes.test.ts',
      'src/services/__tests__/rental-configuration-migration.unit.test.ts',
    ],
    globalSetup: [], setupFiles: [], fileParallelism: false,
  },
});
