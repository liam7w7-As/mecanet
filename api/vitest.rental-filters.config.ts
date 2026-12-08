import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Source schemas only: no shared build, DB setup, migrations or integration bootstrap.
export default defineConfig({
  resolve: { alias: { '@unithor/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)) } },
  test: {
    include: ['src/services/__tests__/rental-filters.unit.test.ts'],
    globalSetup: [], setupFiles: [], fileParallelism: false,
  },
});
