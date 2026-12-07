import { defineConfig } from 'vitest/config';

// Explicitly isolated: never executes DB globalSetup/setupFiles or the integration suite.
export default defineConfig({
  test: {
    include: [
      'src/routes/__tests__/rental-act.routes.unit.test.ts',
      'src/services/__tests__/rental-act-migration.unit.test.ts',
    ],
    globalSetup: [], setupFiles: [], fileParallelism: false,
  },
});
