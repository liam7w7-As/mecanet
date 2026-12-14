import { defineConfig } from 'vitest/config';

/** Isolated checks: never load database setup, migrations, seeds or truncation. */
export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: [],
    setupFiles: [],
    include: [
      'src/services/__tests__/warehouse-reports.unit.test.ts',
      'src/services/exports/__tests__/warehouse-directory-export.unit.test.ts',
      'src/controllers/__tests__/warehouse-report.controller.unit.test.ts',
    ],
  },
});
