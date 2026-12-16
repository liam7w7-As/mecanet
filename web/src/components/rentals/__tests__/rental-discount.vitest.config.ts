import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('../../../../', import.meta.url)),
  resolve: { alias: { '@unithor/shared': fileURLToPath(new URL('../../../../../shared/src/index.ts', import.meta.url)) } },
  esbuild: { jsx: 'automatic' },
  test: {
    globals: true, environment: 'jsdom', setupFiles: ['./src/test/setup.ts'], maxWorkers: 1, minWorkers: 1,
    include: ['./src/components/rentals/__tests__/{RentalDiscountForms,RentalContractDiscount,RentalQuotationForm,RentalForms.phase2,DirectRentalContractForm.phase5,RentalContractDialog.lifecycle,ReservationForm.clients,RentalDynamicPricing.phase3}.test.tsx'],
  },
});
