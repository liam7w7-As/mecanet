import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['src/services/__tests__/rental-identity-scan.test.ts', 'src/routes/__tests__/rental-identity.routes.unit.test.ts'],
  globalSetup: [], setupFiles: [], fileParallelism: false } });
