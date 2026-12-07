import { defineConfig } from 'vitest/config';

// Never runs DB globalSetup/setupFiles or loads the integration file.
export default defineConfig({
  test: {
    include: [
      'src/routes/__tests__/rental-quotation.routes.unit.test.ts',
      'src/services/__tests__/rental-quotation-migration.unit.test.ts',
    ],
    globalSetup: [], setupFiles: [], fileParallelism: false,
  },
});
