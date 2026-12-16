import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('../../../../', import.meta.url)),
  resolve: { alias: { '@unithor/shared': fileURLToPath(new URL('../../../../../shared/src/index.ts', import.meta.url)) } },
  esbuild: { jsx: 'automatic' },
  test: {
    globals: true, environment: 'jsdom', setupFiles: ['./src/test/setup.ts'],
    include: [
      'src/components/rentals/__tests__/RentalConfigurationPanel.*.test.tsx',
      'src/components/rentals/__tests__/RentalTariffsPanel.*.test.tsx',
      'src/components/rentals/__tests__/RentalTariffDialog.ratecards.test.tsx',
      'src/components/rentals/__tests__/RentalTariffAndInsurance.phase2.test.tsx',
    ],
  },
});
