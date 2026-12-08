import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@unithor/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)) } },
  test: {
    globals: true, environment: 'jsdom', setupFiles: ['./src/test/setup.ts'],
    include: [
      'src/components/rentals/__tests__/RentalActDialog.phase5.test.tsx',
      'src/components/rentals/__tests__/RentalSignaturePad.test.tsx',
      'src/hooks/__tests__/useRentalActs.test.ts',
    ],
  },
});
