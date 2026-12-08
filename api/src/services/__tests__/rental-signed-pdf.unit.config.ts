import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Only mocked PDF tests: no database startup, seed, truncate hooks, or Shared build.
export default defineConfig({
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  test: {
    include: ['src/services/__tests__/rental-signed-pdf*.unit.test.ts'],
    environment: 'node', setupFiles: [], globalSetup: [], fileParallelism: false,
  },
});
