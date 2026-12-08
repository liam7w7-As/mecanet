import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  resolve: { alias: { '@unithor/shared': fileURLToPath(new URL('../../../../shared/src/index.ts', import.meta.url)) } },
  test: {
    include: ['src/services/__tests__/rental-finance-review.unit.test.ts'],
    setupFiles: [], globalSetup: [], fileParallelism: false,
  },
});
