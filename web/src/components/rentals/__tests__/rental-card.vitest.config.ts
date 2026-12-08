import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

// Test against current shared source without building or changing shared output.
export default defineConfig({
  root: fileURLToPath(new URL('../../../../', import.meta.url)),
  resolve: { alias: { '@unithor/shared': fileURLToPath(new URL('../../../../../shared/src/index.ts', import.meta.url)) } },
  esbuild: { jsx: 'automatic' },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['./src/components/rentals/__tests__/{RentalCardCapture,RentalDocumentsEditor,rental-card-capture}.test.{ts,tsx}'],
  },
});
