import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Source contracts only. Never load the integration setup that seeds/truncates MySQL.
export default defineConfig({
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  resolve: {
    alias: {
      '@unithor/shared': fileURLToPath(new URL('../../../../shared/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    setupFiles: [],
    globalSetup: [],
    fileParallelism: false,
    include: [
      'src/services/import/__tests__/fleet-rental-category.unit.test.ts',
      'src/services/import/__tests__/fleet-category-template.unit.test.ts',
      'src/services/exports/__tests__/fleet-rental-category.unit.test.ts',
      'src/services/exports/__tests__/export-renderer.test.ts',
    ],
  },
});
