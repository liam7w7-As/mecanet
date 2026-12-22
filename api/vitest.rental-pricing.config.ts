import { defineConfig } from 'vitest/config';

// Only mocked persistence. The default API setup seeds and truncates a database.
export default defineConfig({
  test: {
    include: [
      'src/services/__tests__/rental-phase2.backend.test.ts',
      'src/services/__tests__/rental-contract.backend.unit.test.ts',
    ],
    globalSetup: [], setupFiles: [], fileParallelism: false,
  },
});
