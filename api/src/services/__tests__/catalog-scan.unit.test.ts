import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  env: { OPENAI_API_KEY: '', OPENAI_CATALOG_MODEL: 'test-model' },
}));

vi.mock('../../config/env.js', () => ({ env: mocks.env }));
vi.mock('../../utils/receipt-file.js', () => ({
  detectReceiptFile: () => ({ mimeType: 'image/jpeg' }),
}));

import { catalogScannerConfigured, scanCatalogImage } from '../catalog-scan.service.js';

describe('catalog scan service guards', () => {
  beforeEach(() => {
    mocks.env.OPENAI_API_KEY = '';
  });

  it('reports the scanner as unavailable until an API key is configured', async () => {
    expect(catalogScannerConfigured()).toBe(false);
    await expect(scanCatalogImage(undefined, 1)).rejects.toThrow('aún no está configurado');
  });

  it('requires an image once the scanner is configured', async () => {
    mocks.env.OPENAI_API_KEY = 'test-key';
    expect(catalogScannerConfigured()).toBe(true);
    await expect(scanCatalogImage(undefined, 1)).rejects.toThrow('Selecciona una foto');
  });
});
