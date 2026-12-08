import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// No MySQL initialization, migrations, seed or truncate hooks.
export default defineConfig({
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  resolve: { alias: { '@unithor/shared': fileURLToPath(new URL('../../../../shared/src/index.ts', import.meta.url)) } },
  test: {
    include: [
      'src/services/__tests__/rental-contract.*.unit.test.ts',
      'src/services/__tests__/rental-signature.unit.test.ts',
      'src/routes/__tests__/rental-contract.routes.unit.test.ts',
      'src/routes/__tests__/rental-identity.routes.unit.test.ts',
    ],
    setupFiles: [], globalSetup: [], fileParallelism: false,
  },
});
