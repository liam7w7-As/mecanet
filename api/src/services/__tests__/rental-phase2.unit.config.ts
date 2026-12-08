import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Isolated service tests: never run MySQL seed/truncate hooks or build Shared.
export default defineConfig({
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  resolve: { alias: { '@unithor/shared': fileURLToPath(new URL('../../../../shared/src/index.ts', import.meta.url)) } },
  test: {
    include: ['src/services/__tests__/rental-phase2.*.test.ts'],
    setupFiles: [], globalSetup: [], fileParallelism: false,
  },
});
