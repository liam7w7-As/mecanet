import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// No integration setup, database connection, migrations or truncation.
export default defineConfig({
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  resolve: { alias: { '@unithor/shared': fileURLToPath(new URL('../../../../shared/src/index.ts', import.meta.url)) } },
  test: {
    include: ['src/services/__tests__/rental-fiscal-finance.unit.test.ts'],
    setupFiles: [], globalSetup: [], fileParallelism: false,
  },
});
