import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Explicitly isolated: never executes DB globalSetup/setupFiles or the integration suite.
export default defineConfig({
  resolve: { alias: { '@unithor/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)) } },
  test: {
    include: [
      'src/routes/__tests__/rental-act.routes.unit.test.ts',
      'src/services/__tests__/rental-act-migration.unit.test.ts',
    ],
    globalSetup: [], setupFiles: [], fileParallelism: false,
  },
});
