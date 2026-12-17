// @vitest-environment node
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OfficialDocumentSheets } from '../../common/PdfPreviewModal';

import type { WorkOrder, WorkOrderItem } from '../../../types/entities';
import type { Browser } from 'playwright-core';

const webRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const executablePath = [
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((candidate) => candidate && existsSync(candidate));
const description = 'Parachoque · Delantero — Reparación de plásticos y parachoques, Pintura completa de la pieza, Desmontaje y montaje';

function orderWithItems(count: number, unbroken: boolean): WorkOrder {
  const item = (id: number, descripcion: string, precioUnitario: number): WorkOrderItem => ({
    id, catalogItemId: null, division: 'DP', tipoLinea: 'estandar', unidadMedida: 'unidad',
    descripcion, precioUnitario, cantidad: 1, subtotal: precioUnitario, estadoOperativo: 'pendiente',
    notasOperativas: null, horasHombreEstimadas: null, horasHombreReales: null, assignedUserId: null,
    laborValidatedBy: null, laborValidatedAt: null, laborValidationNote: null,
    stockConsumido: false, stockConsumidoCantidad: 0, stockConsumidoAt: null,
  });
  return {
    id: 1, codigo: 'OT-PRUEBA-PDF', clientId: null, vehicleId: null, estado: 'en_progreso',
    descripcion: null, kilometrajeIngreso: null, fechaIngreso: '2026-12-17T17:00:00Z', fechaEntrega: null,
    createdBy: null, createdAt: '2026-12-17T17:00:00Z', updatedAt: '2026-12-17T17:00:00Z',
    descuentoTipo: 'porcentaje', descuentoValor: 10,
    items: [item(1, 'Capó · Única — Pintura completa de la pieza', 117000),
      item(2, unbroken ? `${description} QA${'X'.repeat(120)}` : description, 151000),
      ...Array.from({ length: count - 2 }, (_, index) => item(index + 3, `Servicio PRUEBA ${index + 3}`, 1000))],
  };
}

// Real Chromium layout: jsdom cannot detect a table expanding beyond its paper.
// No application server or API is used; all browser requests are intercepted.
describe.skipIf(!executablePath)('OT sheet column containment', () => {
  let browser: Browser;
  let css: string;

  beforeAll(async () => {
    const main = await readFile(join(webRoot, 'src/main.tsx'), 'utf8');
    const imports = [...main.matchAll(/import '\.\/(.+\.css)';/g)].map((match) => match[1]);
    const server = await createServer({
      root: webRoot, configFile: false, logLevel: 'silent',
      server: { middlewareMode: true, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
    });
    try {
      const styles = await Promise.all(imports.map((path) => server.transformRequest(`/src/${path}?direct`)));
      css = styles.map((result) => result!.code).join('\n');
    } finally {
      await server.close();
    }
    browser = await chromium.launch({ executablePath, headless: true });
  }, 60000);

  afterAll(async () => { await browser?.close(); }, 30000);

  it.each([2, 12, 24].flatMap((count) => [false, true].map((unbroken) => ({ count, unbroken }))))(
    'keeps subtotal headers and amounts on paper with $count lines (unbroken=$unbroken)',
    async ({ count, unbroken }) => {
      const markup = renderToStaticMarkup(<OfficialDocumentSheets type="work-order" workOrder={orderWithItems(count, unbroken)} measure={false} />);
      const page = await browser.newPage({ viewport: { width: 816, height: 1056 } });
      await page.route('**/*', async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/marca.webp') {
          await route.fulfill({ body: await readFile(join(webRoot, 'public/marca.webp')), contentType: 'image/webp' });
        } else {
          await route.abort();
        }
      });
      try {
        await page.setContent(`<base href="http://ot-sheet.invalid/"><style>${css}</style>${markup}`);
        const geometry = await page.evaluate(() => {
          const sheet = document.querySelector<HTMLElement>('#pdf-sheet-page-1')!;
          const table = sheet.querySelector('table')!;
          const rect = (element: Element) => {
            const box = element.getBoundingClientRect();
            return { left: box.left, right: box.right, width: box.width, height: box.height };
          };
          const textRects = (element: Element) => {
            const range = document.createRange(); range.selectNodeContents(element);
            return Array.from(range.getClientRects(), ({ left, right, top }) => ({ left, right, top }));
          };
          const rows = Array.from(table.querySelectorAll('[data-document-item]'));
          return {
            sheet: rect(sheet), table: rect(table), text: sheet.textContent,
            headers: textRects(table.querySelector('thead th:last-child')!),
            amounts: rows.flatMap((row) => textRects(row.lastElementChild!)),
            descriptionLines: textRects(rows[1].children[1].firstElementChild!),
            sheets: document.querySelectorAll('.pdf-paper-sheet').length,
          };
        });
        expect(geometry.sheet.width).toBe(816);
        expect(geometry.sheet.height).toBe(1056);
        expect(geometry.sheets).toBe(2);
        expect(geometry.table.left).toBeCloseTo(geometry.sheet.left + 34, 0);
        expect(geometry.table.right).toBeLessThanOrEqual(geometry.sheet.right - 34 + 1);
        for (const text of [...geometry.headers, ...geometry.amounts]) {
          expect(text.right).toBeLessThanOrEqual(geometry.table.right + 1);
        }
        expect(new Set(geometry.descriptionLines.map(({ top }) => top)).size).toBeGreaterThan(1);
        if (count === 2) {
          expect(geometry.text).toContain('$117.000');
          expect(geometry.text).toContain('$151.000');
          expect(geometry.text).toContain('$268.000');
          expect(geometry.text).toContain('$287.028');
        }
        const artifacts = process.env.WORK_ORDER_SHEET_ARTIFACT_DIR;
        if (artifacts && count === 2 && !unbroken) {
          await mkdir(artifacts, { recursive: true });
          await page.locator('#pdf-sheet-page-1').screenshot({ path: join(artifacts, 'ot-long-description-after.png') });
        }
      } finally {
        await page.close();
      }
    }, 30000,
  );
});
