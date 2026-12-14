import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Deliberately isolated from the application SQL setup.
export default defineConfig({
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  test: { environment: 'node', setupFiles: [], globalSetup: [], include: ['src/services/__tests__/catalog-product-images.unit.test.ts'] },
});
