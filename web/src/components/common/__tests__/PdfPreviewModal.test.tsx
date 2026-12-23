import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render as renderView, screen, waitFor, within } from '@testing-library/react';
import { WORK_ORDER_INSPECTION_PHOTO_SLOTS } from '@unithor/shared';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useModalOverlay } from '../../../hooks/useModalOverlay';
import { formatClp } from '../../../lib/formatters';
import { preparePdfImages } from '../../../lib/pdf-images';
import { getQuotationDocumentPages } from '../../quotations/QuotationDocument';
import { getQuotationPhotoPages } from '../../quotations/QuotationPhotoSheets';
import { BrandingSnapshotProvider } from '../BrandingContext';
import PdfPreviewModal, { OfficialDocumentSheets } from '../PdfPreviewModal';

import type { Quotation, WorkOrder } from '../../../types/entities';
import type { PublicBranding } from '@unithor/shared';
import type { ReactNode } from 'react';

const render = (view: ReactNode) => renderView(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}>
    {view}
  </QueryClientProvider>,
);

const mockWorkOrder: WorkOrder = {
  id: 101,
  codigo: 'OT-2026-0101',
  clientId: 1,
  contactClientId: 1,
  billingClientId: 1,
  vehicleId: 1,
  estado: 'en_progreso',
  descripcion: 'Revisión general y cambio de aceite',
  kilometrajeIngreso: 45000,
  fechaIngreso: '2026-09-16T10:00:00.000Z',
  fechaEntrega: null,
  createdBy: 1,
  createdAt: '2026-09-16T10:00:00.000Z',
  updatedAt: '2026-09-16T10:00:00.000Z',
  client: {
    id: 1,
    rut: '12345678-9',
    nombre: 'Transportes del Norte SpA',
    telefono: '+56 9 1111 2222',
  },
  contact: {
    clientId: 1,
    nombre: 'Carlos Choque',
    rut: '12345678-9',
    telefono: '+56 9 1111 2222',
    email: 'contacto@transnorte.cl',
  },
  billing: {
    clientId: 1,
    nombre: 'Transportes del Norte SpA',
    rut: '76543210-K',
    tipo: 'empresa',
    direccion: 'Av. Las Parcelas 123',
    telefono: '+56 9 1111 2222',
    email: 'factura@transnorte.cl',
    comuna: 'Iquique',
    region: 'Tarapacá',
  },
  vehicle: {
    id: 1,
    patente: 'HG-TR-34',
    marca: 'Toyota',
    modelo: 'Hilux',
    ano: 2022,
    color: 'Blanco',
    combustible: 'Diésel',
  },
  creator: {
    id: 1,
    nombre: 'Patricio Asesor',
    email: 'patricio@unithor.cl',
  },
  inspection: {
    id: 1,
    nivelCombustible: 'medio',
    llantaDelanteraIzquierda: 'bueno',
    llantaDelanteraDerecha: 'bueno',
    llantaTraseraIzquierda: 'regular',
    llantaTraseraDerecha: 'regular',
    inventario: ['botiquin', 'extintor', 'triangulo', 'gata', 'herramientas'],
    objetosValor: 'Herramientas personales en caja',
    observaciones: 'Golpe menor en parachoque delantero',
    inspectedBy: 1,
    createdAt: '2026-09-16T10:00:00.000Z',
    updatedAt: '2026-09-16T10:00:00.000Z',
    photos: [],
  },
  items: [
    {
      id: 1,
      catalogItemId: 1,
      descripcion: 'Cambio de Aceite 5W30 Sintético',
      tipoLinea: 'estandar',
      unidadMedida: 'unidad',
      cantidad: 1,
      precioUnitario: 65000,
      subtotal: 65000,
      estadoOperativo: 'completado',
      notasOperativas: null,
      horasHombreEstimadas: null,
      horasHombreReales: null,
      assignedUserId: null,
      laborValidatedBy: null,
      laborValidatedAt: null,
      laborValidationNote: null,
      stockConsumido: false,
      stockConsumidoCantidad: 0,
      stockConsumidoAt: null,
    },
    {
      id: 2,
      catalogItemId: 2,
      descripcion: 'Filtro de Aceite Original',
      tipoLinea: 'parte',
      unidadMedida: 'unidad',
      cantidad: 1,
      precioUnitario: 15000,
      subtotal: 15000,
      estadoOperativo: 'completado',
      notasOperativas: null,
      horasHombreEstimadas: null,
      horasHombreReales: null,
      assignedUserId: null,
      laborValidatedBy: null,
      laborValidatedAt: null,
      laborValidationNote: null,
      stockConsumido: true,
      stockConsumidoCantidad: 1,
      stockConsumidoAt: '2026-09-16T10:00:00.000Z',
    },
  ],
};

const mockQuotation: Quotation = {
  id: 202,
  codigo: 'COT-2026-0202',
  workOrderId: 101,
  clientId: 1,
  vehicleId: 1,
  asesorId: 1,
  estadoPago: 'por_pagar',
  subtotal: 80000,
  total: 95200,
  pagado: 0,
  notas: 'Valores válidos por 15 días.',
  createdAt: '2026-09-16T11:00:00.000Z',
  updatedAt: '2026-09-16T11:00:00.000Z',
  client: {
    id: 1,
    rut: '12345678-9',
    nombre: 'Transportes del Norte SpA',
    telefono: '+56 9 1111 2222',
  },
  vehicle: {
    id: 1,
    patente: 'HG-TR-34',
    marca: 'Toyota',
    modelo: 'Hilux',
  },
  asesor: {
    id: 1,
    nombre: 'Patricio Asesor',
    email: 'patricio@unithor.cl',
  },
  workOrder: {
    id: 101,
    codigo: 'OT-2026-0101',
    estado: 'en_progreso',
  },
  items: [
    {
      id: 1,
      catalogItemId: 1,
      descripcion: 'Cambio de Aceite 5W30 Sintético',
      tipoLinea: 'estandar',
      unidadMedida: 'unidad',
      cantidad: 1,
      precioUnitario: 65000,
      subtotal: 65000,
      estadoOperativo: 'completado',
      notasOperativas: null,
    },
    {
      id: 2,
      catalogItemId: 2,
      descripcion: 'Filtro de Aceite Original',
      tipoLinea: 'parte',
      unidadMedida: 'unidad',
      cantidad: 1,
      precioUnitario: 15000,
      subtotal: 15000,
      estadoOperativo: 'completado',
      notasOperativas: null,
    },
  ],
};

describe('PdfPreviewModal', () => {
  const onClose = vi.fn();
  const onDownload = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    { name: 'sin descuentos', lineType: null, lineValue: 0, generalType: null, generalValue: 0,
      lineNet: 65000, lineDiscount: 0, generalDiscount: 0, neto: 80000, iva: 15200, total: 95200 },
    { name: 'descuento fijo por ítem y general porcentual', lineType: 'fijo', lineValue: 10000, generalType: 'porcentaje', generalValue: 10,
      lineNet: 55000, lineDiscount: 10000, generalDiscount: 7000, neto: 63000, iva: 11970, total: 74970 },
    { name: 'descuento porcentual por ítem y general fijo', lineType: 'porcentaje', lineValue: 10, generalType: 'fijo', generalValue: 3500,
      lineNet: 58500, lineDiscount: 6500, generalDiscount: 3500, neto: 70000, iva: 13300, total: 83300 },
    { name: 'descuento general del 100%', lineType: null, lineValue: 0, generalType: 'porcentaje', generalValue: 100,
      lineNet: 65000, lineDiscount: 0, generalDiscount: 80000, neto: 0, iva: 0, total: 0 },
  ] as const)('muestra netos e IVA una vez en vista previa y documento oficial: $name', (scenario) => {
    const workOrder: WorkOrder = {
      ...mockWorkOrder,
      descuentoTipo: scenario.generalType,
      descuentoValor: scenario.generalValue,
      quotation: { id: 202, codigo: 'COT-2026-0202', estadoPago: 'por_pagar', total: scenario.total, pagado: 0, saldoPendiente: scenario.total },
      items: mockWorkOrder.items!.map((item, index) => index === 0
        ? { ...item, descuentoTipo: scenario.lineType, descuentoValor: scenario.lineValue }
        : item),
    };
    const before = JSON.stringify(workOrder);
    render(<PdfPreviewModal type="work-order" workOrder={workOrder} onClose={onClose} />);

    const preview = screen.getByRole('dialog').querySelector('.pdf-paper-sheet')!;
    const official = document.querySelector('#unithor-print-portal [data-official-template]')!;
    const summaryValue = (root: Element, label: string) => within(root as HTMLElement).getByText(label).parentElement;
    for (const root of [preview, official]) {
      expect(root.querySelector('[data-document-item]')).toHaveTextContent(formatClp(15000));
      expect(Array.from(root.querySelectorAll('[data-document-item]')).find((row) => row.textContent?.includes('Cambio de Aceite'))).toHaveTextContent(formatClp(scenario.lineNet));
      expect(summaryValue(root, 'Neto:')).toHaveTextContent(formatClp(scenario.neto));
      expect(summaryValue(root, 'IVA (19%):')).toHaveTextContent(formatClp(scenario.iva));
      expect(summaryValue(root, 'TOTAL:')).toHaveTextContent(formatClp(scenario.total));
      if (scenario.lineDiscount) expect(summaryValue(root, 'Dto. por ítem:')).toHaveTextContent(`−${formatClp(scenario.lineDiscount)}`);
      if (scenario.generalDiscount) {
        const label = scenario.generalType === 'porcentaje' ? `Dto. general (${scenario.generalValue}%):` : 'Dto. general:';
        expect(summaryValue(root, label)).toHaveTextContent(`−${formatClp(scenario.generalDiscount)}`);
      }
    }
    expect(official.querySelectorAll('.pdf-paper-sheet')).toHaveLength(2);
    expect(official).toHaveTextContent('CONDICIONES GENERALES DEL SERVICIO');
    expect(JSON.stringify(workOrder)).toBe(before);
  });

  it('renderiza la previsualización de OT en Página 1 (Anverso)', () => {
    render(
      <PdfPreviewModal
        type="work-order"
        workOrder={mockWorkOrder}
        onClose={onClose}
        onDownload={onDownload}
      />,
    );

    // Título y código
    expect(screen.getByText(/Vista Previa PDF:/i)).toBeInTheDocument();
    expect(screen.getAllByText('OT-2026-0101').length).toBeGreaterThanOrEqual(1);

    // Contenido de la Página 1
    expect(screen.getAllByText('Transportes del Norte SpA').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/HG-?TR-?34/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Cambio de Aceite 5W30 Sintético').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/INSPECCIÓN DE INGRESO/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Página 1 de 2').length).toBeGreaterThanOrEqual(1);
    const official = document.getElementById('unithor-print-portal')!;
    expect(official).toHaveTextContent('2022');
    expect(official).toHaveTextContent('Blanco');
    expect(official).toHaveTextContent('Diésel');
  });

  it('permite alternar a la Página 2 (Reverso Legal) con las cláusulas y firmas', () => {
    render(
      <PdfPreviewModal
        type="work-order"
        workOrder={mockWorkOrder}
        onClose={onClose}
      />,
    );

    const btnPag2 = screen.getByRole('button', { name: /Pág 2 \(Reverso Legal\)/i });
    fireEvent.click(btnPag2);

    expect(screen.getAllByText(/CONDICIONES GENERALES DEL SERVICIO/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/UNITHOR SERVICIOS INTEGRALES SPA/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/FIRMA ASESOR UNITHOR/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/FIRMA CLIENTE \/ CONFORMIDAD/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Página 2 de 2').length).toBeGreaterThanOrEqual(1);
  });

  it('permite alternar entre Color y B/N', () => {
    render(
      <PdfPreviewModal
        type="work-order"
        workOrder={mockWorkOrder}
        onClose={onClose}
      />,
    );

    const btnBw = screen.getByRole('button', { name: 'B/N' });
    fireEvent.click(btnBw);

    const btnColor = screen.getByRole('button', { name: 'Color' });
    expect(btnBw).toHaveClass('bg-slate-600');
    fireEvent.click(btnColor);
    expect(btnColor).toHaveClass('bg-slate-600');
  });

  it('ejecuta window.print() al pulsar Imprimir', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => undefined);

    render(
      <PdfPreviewModal
        type="work-order"
        workOrder={mockWorkOrder}
        onClose={onClose}
      />,
    );

    document.querySelectorAll('img').forEach((image) => {
      Object.defineProperty(image, 'complete', { value: true });
      Object.defineProperty(image, 'naturalWidth', { value: 200 });
    });
    fireEvent.click(screen.getByRole('button', { name: /Imprimir/i }));
    await waitFor(() => expect(printSpy).toHaveBeenCalled());
    printSpy.mockRestore();
  });

  it('ejecuta la descarga o callback al pulsar Descargar PDF', () => {
    render(
      <PdfPreviewModal
        type="work-order"
        workOrder={mockWorkOrder}
        onClose={onClose}
        onDownload={onDownload}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Descargar PDF/i }));
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it('renderiza la previsualización de Cotización Comercial', () => {
    render(
      <PdfPreviewModal
        type="quotation"
        quotation={mockQuotation}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole('dialog', { name: /Vista previa \/ Descargar PDF/ })).toHaveAttribute('data-preview-type', 'quotation');
    expect(screen.getByRole('button', { name: 'Color' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'B/N' }));
    expect(screen.getByRole('button', { name: 'B/N' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Color' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByText('COT-2026-0202').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('COTIZACIÓN').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('COTIZACIÓN COMERCIAL')).not.toBeInTheDocument();
    expect(screen.getAllByText('Según OT: OT-2026-0101').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Valores válidos por 15 días/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Página 1 de 1').length).toBeGreaterThanOrEqual(1);
  });

  it('mantiene el margen de perforación en la oferta, sus continuaciones y los dos tipos de anexo', () => {
    const quotation = {
      ...mockQuotation,
      fotoUrls: ['/api/quotations/202/foto'],
      workOrder: { ...mockQuotation.workOrder!, inspectionPhotos: [{
        id: 1, slot: WORK_ORDER_INSPECTION_PHOTO_SLOTS[0], mimeType: 'image/png', sizeBytes: 1024, uploadedBy: 1,
        createdAt: mockQuotation.createdAt, updatedAt: mockQuotation.updatedAt, url: '/api/quotations/202/inspection/photos/front',
      }] },
      items: Array.from({ length: 50 }, (_, i) => ({ ...mockQuotation.items![0], id: i + 1 })),
    };
    const view = render(<OfficialDocumentSheets type="quotation" quotation={quotation} />);
    const sheets = view.container.querySelectorAll('.pdf-paper-sheet');
    expect(sheets.length).toBeGreaterThan(3);
    for (const sheet of sheets) {
      expect(sheet).toHaveStyle({ paddingLeft: '70px', paddingRight: '28px', width: '816px' });
    }
  });

  it('muestra la foto principal y el código de catálogo solo en la fila vinculada', () => {
    const product = { id: 2, codigo: 'U-106', tipo: 'parte' as const, nombre: 'Filtro',
      imagenPrincipal: { id: 'img', nombre: 'Filtro', url: '/api/catalog/2/images/img/file' } };
    const quotation = { ...mockQuotation, items: [
      { ...mockQuotation.items![1], catalogItem: product },
      { ...mockQuotation.items![0], tipoLinea: 'parte' as const, catalogItemId: null },
    ] };
    const view = render(<OfficialDocumentSheets type="quotation" quotation={quotation} />);
    const table = view.container.querySelector('table')!;
    expect(table).toHaveTextContent('CÓDIGO');
    expect(table).toHaveTextContent('U-106');
    expect(table.querySelectorAll('img')).toHaveLength(1);
    expect(table.querySelector('img')).toHaveAttribute('src', product.imagenPrincipal.url + '?size=thumbnail');
    expect(table.querySelectorAll('[data-document-item]')).toHaveLength(2);
    expect(table.querySelector('[data-document-subtotal]')).toBeNull();
    expect(view.container).toHaveTextContent('DATOS DE TRANSFERENCIA');
    expect(view.container).toHaveTextContent('sujetos a confirmación');
  });

  it('omite el bloque de vehículo en vista previa e impresión de una COT de repuestos', () => {
    render(<PdfPreviewModal type="quotation" quotation={{ ...mockQuotation, vehicleId: null, vehicle: null, workOrderId: null, workOrder: null }} onClose={onClose} />);
    expect(screen.queryByText('DATOS DEL VEHÍCULO')).not.toBeInTheDocument();
    const portal = document.getElementById('unithor-print-portal')!;
    expect(portal).not.toHaveTextContent('DATOS DEL VEHÍCULO');
    expect(portal).toHaveTextContent('Asesor asignado:');
    expect(screen.getAllByText('DATOS DEL CLIENTE').length).toBeGreaterThan(0);
  });

  it('conserva las condiciones predeterminadas al elegir solo la validez en el formulario', () => {
    render(<PdfPreviewModal type="quotation" quotation={{ ...mockQuotation,
      formaPago: 'transferencia', disponibilidadTrabajo: '', validezDias: 12,
    }} onClose={onClose} />);
    const portal = document.getElementById('unithor-print-portal')!;
    expect(portal).toHaveTextContent('Método de pago: Transferencia bancaria');
    expect(portal).toHaveTextContent('Disponibilidad: Previa coordinación');
    expect(portal).toHaveTextContent('Validez: 12 días corridos');
  });

  it('incluye condiciones, descuentos y ambas cuentas en el PDF sin ofrecer tarjetas', () => {
    render(<PdfPreviewModal type="quotation" quotation={{ ...mockQuotation, total: 63000, subtotal: 80000,
      formaPago: 'transferencia', disponibilidadTrabajo: 'Disponible desde el lunes', validezDias: 7,
      descuentoTipo: 'porcentaje', descuentoValor: 10,
      items: mockQuotation.items!.map((item, index) => index === 0 ? { ...item, descuentoTipo: 'fijo', descuentoValor: 10000, subtotal: 55000 } : item),
    }} onClose={onClose} />);
    const portal = document.getElementById('unithor-print-portal')!;
    for (const text of ['BCI', '89938 640', 'BANCO DE CHILE', '1073164200', '77.374.788-1', 'contacto@unithor.cl',
      'Disponible desde el lunes', '7 días corridos', 'Descuentos por ítem', 'Dto. general (10%)', '$63.000']) {
      expect(portal).toHaveTextContent(text);
    }
    expect(portal).not.toHaveTextContent('Débito/Crédito');
    expect(portal).toHaveTextContent('IVA (19%)');
  });

  it('pagina los conceptos extensos sin reducir toda la cotización a una sola hoja', () => {
    const items = Array.from({ length: 40 }, (_, index) => ({ ...mockQuotation.items![0], id: index + 1, descripcion: `Servicio ${index + 1}: ${'Trabajo de mantenimiento y revisión. '.repeat(5)}` }));
    render(<PdfPreviewModal type="quotation" quotation={{ ...mockQuotation, items, notas: 'Condiciones adicionales. '.repeat(150) }} onClose={onClose} />);
    const portal = document.getElementById('unithor-print-portal')!;
    const sheets = portal.querySelectorAll('[data-quotation-sheet]');
    expect(sheets.length).toBeGreaterThan(3);
    expect(portal.querySelectorAll('[data-document-item]')).toHaveLength(40);
    expect(sheets[sheets.length - 1]).toHaveTextContent(`Página ${sheets.length} de ${sheets.length}`);
  });

  it('conserva los datos de vehículo cuando la COT tiene uno asociado', () => {
    render(<PdfPreviewModal type="quotation" quotation={mockQuotation} onClose={onClose} />);
    expect(screen.getAllByText('DATOS DEL VEHÍCULO').length).toBeGreaterThan(0);
    expect(document.getElementById('unithor-print-portal')).toHaveTextContent(/HG-?TR-?34/);
  });

  it('cierra el modal al presionar el botón X o la tecla Escape', () => {
    render(
      <PdfPreviewModal
        type="work-order"
        workOrder={mockWorkOrder}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar vista previa' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('cierra solo la vista PDF y conserva abierta la ficha y su bloqueo de scroll', () => {
    const Parent = () => {
      const [showPreview, setShowPreview] = useState(false);
      const panel = useModalOverlay({ isOpen: true, onClose });
      return <section role="dialog" aria-label="Ficha" ref={panel} tabIndex={-1}>
        <button onClick={() => setShowPreview(true)}>Ver PDF</button>
        {showPreview && <PdfPreviewModal type="quotation" quotation={mockQuotation} onClose={() => setShowPreview(false)} />}
      </section>;
    };
    render(<Parent />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver PDF' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'Ficha' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('incluye las nueve fotos dentro del anverso de la OT y mantiene solo dos hojas', () => {
    const photos = WORK_ORDER_INSPECTION_PHOTO_SLOTS.map((slot, index) => ({
      id: index + 1, slot, mimeType: 'image/png', sizeBytes: 1024, uploadedBy: 1,
      createdAt: mockWorkOrder.createdAt, updatedAt: mockWorkOrder.updatedAt,
      url: `/api/work-orders/101/inspection/photos/${slot}`,
    }));
    render(<PdfPreviewModal type="work-order" onClose={onClose}
      workOrder={{ ...mockWorkOrder, inspection: { ...mockWorkOrder.inspection!, photos } }} />);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByRole('img', { name: /^Foto / })).toHaveLength(9);
    expect(within(dialog).queryByRole('button', { name: /Fotos de recepción/ })).not.toBeInTheDocument();
    expect(within(dialog).getAllByText('Página 1 de 2').length).toBeGreaterThanOrEqual(1);

    const printPortal = document.getElementById('unithor-print-portal')!;
    expect(printPortal.querySelectorAll('img[alt^="Foto "]')).toHaveLength(9);
    expect(printPortal.querySelectorAll('.pdf-paper-sheet')).toHaveLength(2);
  });

  it('incluye el anexo con las nueve fotos de la COT al imprimir o descargar desde cualquier pestaña', () => {
    const photos = WORK_ORDER_INSPECTION_PHOTO_SLOTS.map((slot, index) => ({
      id: index + 1, slot, mimeType: 'image/png', sizeBytes: 1024, uploadedBy: 1,
      createdAt: mockWorkOrder.createdAt, updatedAt: mockWorkOrder.updatedAt,
      url: `/api/quotations/202/inspection/photos/${slot}`,
    }));
    render(<PdfPreviewModal type="quotation" onClose={onClose}
      quotation={{ ...mockQuotation, workOrder: { ...mockQuotation.workOrder!, inspectionPhotos: photos } }} />);

    expect(within(screen.getByRole('dialog')).queryAllByRole('img', { name: /^Foto / })).toHaveLength(0);
    const printPortal = document.getElementById('unithor-print-portal')!;
    expect(printPortal.querySelectorAll('img[alt^="Foto "]')).toHaveLength(9);
    expect(printPortal.querySelectorAll('.pdf-paper-sheet')).toHaveLength(2);
    expect(printPortal).toHaveTextContent('Página 1 de 2');
    expect(printPortal).toHaveTextContent('Página 2 de 2');

    fireEvent.click(screen.getByRole('button', { name: 'Fotos de recepción (9)' }));
    expect(within(screen.getByRole('dialog')).getAllByRole('img', { name: /^Foto / })).toHaveLength(9);
    expect(printPortal.querySelectorAll('img[alt^="Foto "]')).toHaveLength(9);
    expect(printPortal.querySelectorAll('.pdf-paper-sheet')).toHaveLength(2);
  });

  it.each([1, 2, 9, 10])('incluye %s adjuntos propios de una COT D&P sin OT en vista previa y exportación', (count) => {
    const urls = Array.from({ length: count }, (_, index) => `/api/quotations/202/fotos/${index + 1}`);
    const quotation: Quotation = { ...mockQuotation, origen: 'dp', workOrderId: null, workOrder: null,
      fotoUrl: urls[0], fotoUrls: urls };
    const original = JSON.stringify(quotation);
    render(<PdfPreviewModal type="quotation" quotation={quotation} onClose={onClose} />);
    const portal = document.getElementById('unithor-print-portal')!;
    const totalPages = 1 + Math.ceil(count / 9);
    expect(portal.querySelectorAll('.pdf-paper-sheet')).toHaveLength(totalPages);
    expect(Array.from(portal.querySelectorAll('[data-quotation-photo]'), (image) => image.getAttribute('src'))).toEqual(urls);
    expect(portal).toHaveTextContent(`Página 1 de ${totalPages}`);
    expect(portal).toHaveTextContent(`Página ${totalPages} de ${totalPages}`);
    expect(portal.querySelector('[data-quotation-photo-sheet]')).not.toHaveTextContent(mockQuotation.client!.nombre);

    fireEvent.click(screen.getByRole('button', { name: `Fotos adjuntas (${count})` }));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getAllByRole('img', { name: /^Foto adjunta / })).toHaveLength(count);
    expect(dialog.getByRole('img', { name: `Foto adjunta ${count}` })).toHaveAttribute('src', urls[count - 1]);
    fireEvent.click(screen.getByRole('button', { name: 'Cotización' }));
    expect(dialog.queryByRole('img', { name: /^Foto adjunta / })).not.toBeInTheDocument();
    expect(portal.querySelectorAll('[data-quotation-photo]')).toHaveLength(count);
    expect(JSON.stringify(quotation)).toBe(original);
  });

  it('conserva fotoUrl heredado y respeta la lista persistida de adjuntos sin duplicar la primera foto', () => {
    const legacy = '/api/quotations/202/foto';
    expect(getQuotationPhotoPages({ fotoUrl: legacy })).toEqual([[legacy]]);
    expect(getQuotationPhotoPages({ fotoUrl: legacy, fotoUrls: [] })).toEqual([]);
    expect(getQuotationPhotoPages({ fotoUrl: legacy, fotoUrls: ['/api/quotations/202/fotos/2'] }))
      .toEqual([['/api/quotations/202/fotos/2']]);
    const view = render(<OfficialDocumentSheets type="quotation" quotation={{ ...mockQuotation, fotoUrl: legacy }} />);
    expect(view.container.querySelectorAll('[data-quotation-photo]')).toHaveLength(1);
    expect(view.container.querySelector('[data-quotation-photo]')).toHaveAttribute('src', legacy);
    expect(view.container.querySelectorAll('.pdf-paper-sheet')).toHaveLength(2);
  });

  it('mantiene ambos anexos y numera recepción y adjuntos en la misma exportación', () => {
    const reception = { id: 1, slot: 'frontal' as const, mimeType: 'image/png', sizeBytes: 1024, uploadedBy: null,
      createdAt: mockQuotation.createdAt, updatedAt: mockQuotation.updatedAt, url: '/api/quotations/202/inspection/photos/frontal' };
    const quotation: Quotation = { ...mockQuotation, workOrder: { ...mockQuotation.workOrder!, inspectionPhotos: [reception] },
      fotoUrls: ['/api/quotations/202/foto', '/api/quotations/202/fotos/2'] };
    const manual = render(<PdfPreviewModal type="quotation" quotation={quotation} onClose={onClose} />);
    const portal = document.getElementById('unithor-print-portal')!;
    expect(portal.querySelectorAll('.pdf-paper-sheet')).toHaveLength(3);
    expect(portal.querySelectorAll('[data-inspection-photo]')).toHaveLength(1);
    expect(portal.querySelectorAll('[data-quotation-photo]')).toHaveLength(2);
    expect(portal).toHaveTextContent('Fotos de recepción (1) · Página 2 de 3');
    expect(portal).toHaveTextContent('Página 3 de 3');
    const expected = portal.querySelector('[data-official-template]')!.innerHTML;
    manual.unmount();
    const official = render(<OfficialDocumentSheets type="quotation" quotation={quotation} measure={false} />);
    expect(official.container.querySelector('[data-official-template]')!.innerHTML).toBe(expected);
  });

  it('bloquea la exportación si falla una foto adjunta en lugar de producir un PDF incompleto', async () => {
    render(<PdfPreviewModal type="quotation" quotation={{ ...mockQuotation, fotoUrls: ['/api/quotations/202/foto'] }} onClose={onClose} />);
    const portal = document.getElementById('unithor-print-portal')!;
    fireEvent.error(portal.querySelector('[data-quotation-photo]')!);
    expect(portal.querySelector('[data-pdf-image-error]')).toBeInTheDocument();
    await expect(preparePdfImages(portal)).rejects.toThrow('Una foto no está disponible');
  });

  it('mantiene todos los servicios y solo dos hojas en una OT extensa', () => {
    const items = Array.from({ length: 40 }, (_, index) => ({
      ...mockWorkOrder.items![0],
      id: index + 1,
      descripcion: `Servicio ${index + 1}: ${'Trabajo de mantenimiento y revisión. '.repeat(3)}`,
    }));
    render(<PdfPreviewModal type="work-order" onClose={onClose}
      workOrder={{ ...mockWorkOrder, items }} />);

    const printPortal = document.getElementById('unithor-print-portal')!;
    expect(printPortal.querySelectorAll('.pdf-paper-sheet')).toHaveLength(2);
    expect(printPortal.querySelectorAll('[data-document-item]')).toHaveLength(40);
  });
});

describe('Shared approved document templates', () => {
  it.each(['work-order', 'quotation'] as const)('imprime el teléfono y el correo configurados en los encabezados de %s', (type) => {
    const branding: PublicBranding = {
      razonSocial: 'Taller de prueba SpA',
      nombreComercial: 'Taller de prueba',
      rut: '77.374.788-1',
      direccion: 'Dirección de prueba',
      region: null,
      comuna: null,
      telefono: '+56 9 8765 4321',
      email: 'taller@empresa.example',
      sitioWeb: null,
      tieneLogo: false,
      logoUrl: null,
      logoUpdatedAt: null,
    };
    render(
      <BrandingSnapshotProvider branding={branding}>
        <PdfPreviewModal type={type} workOrder={mockWorkOrder} quotation={mockQuotation} onClose={() => undefined} />
      </BrandingSnapshotProvider>,
    );

    const headers = document.querySelectorAll('#unithor-print-portal .pdf-paper-sheet header');
    expect(headers).toHaveLength(type === 'work-order' ? 2 : 1);
    for (const header of headers) {
      expect(header).toHaveTextContent('Fono: +56 9 8765 4321');
      expect(header).toHaveTextContent('taller@empresa.example');
    }
  });

  it('renders the identical OT pages for email and the existing preview portal', () => {
    const manual = render(<PdfPreviewModal type="work-order" workOrder={mockWorkOrder} onClose={() => undefined} />);
    const expected = document.querySelector('#unithor-print-portal [data-official-template]')?.innerHTML;
    expect(expected).toContain('CONDICIONES GENERALES DEL SERVICIO');
    manual.unmount();
    const automatic = render(<OfficialDocumentSheets type="work-order" workOrder={mockWorkOrder} measure={false} />);
    expect(automatic.container.querySelector('[data-official-template]')?.innerHTML).toBe(expected);
    expect(automatic.container.querySelectorAll('.pdf-paper-sheet')).toHaveLength(2);
  });
  it('renders the identical quotation for email and its approved preview portal', () => {
    const manual = render(<PdfPreviewModal type="quotation" quotation={mockQuotation} onClose={() => undefined} />);
    const expected = document.querySelector('#unithor-print-portal [data-official-template]')?.innerHTML;
    expect(expected).toContain('COTIZACIÓN');
    manual.unmount();
    const automatic = render(<OfficialDocumentSheets type="quotation" quotation={mockQuotation} measure={false} />);
    expect(automatic.container.querySelector('[data-official-template]')?.innerHTML).toBe(expected);
  });

  it('keeps the quotation photo annex and numbering in the automatic email template', () => {
    const photos = WORK_ORDER_INSPECTION_PHOTO_SLOTS.map((slot, index) => ({
      id: index + 1, slot, mimeType: 'image/png', sizeBytes: 1024, uploadedBy: 1,
      createdAt: mockWorkOrder.createdAt, updatedAt: mockWorkOrder.updatedAt,
      url: `/api/quotations/202/inspection/photos/${slot}`,
    }));
    const quotation: Quotation = { ...mockQuotation, workOrder: { ...mockQuotation.workOrder!, inspectionPhotos: photos } };
    const manual = render(<PdfPreviewModal type="quotation" quotation={quotation} onClose={() => undefined} />);
    const expected = document.querySelector('#unithor-print-portal [data-official-template]')?.innerHTML;
    manual.unmount();
    const automatic = render(<OfficialDocumentSheets type="quotation" quotation={quotation} measure={false} />);
    expect(automatic.container.querySelector('[data-official-template]')?.innerHTML).toBe(expected);
    expect(automatic.container.querySelectorAll('.pdf-paper-sheet')).toHaveLength(2);
    expect(automatic.container.querySelectorAll('[data-inspection-photo]')).toHaveLength(9);
    expect(automatic.container).toHaveTextContent('Página 2 de 2');
  });

});

describe('Documentos oficiales por división', () => {
  const items = (): NonNullable<WorkOrder['items']> => [
    { ...mockWorkOrder.items![0], id: 3, division: 'MEC', cantidad: 1, precioUnitario: 10000, subtotal: 10000, descripcion: 'Diagnóstico mecánico' },
    { ...mockWorkOrder.items![1], id: 2, division: 'ACC', precioUnitario: 30000, subtotal: 27000, descuentoTipo: 'porcentaje', descuentoValor: 10, descripcion: 'Repuesto encargado' },
    { ...mockWorkOrder.items![0], id: 1, division: 'DP', cantidad: 2, precioUnitario: 10000, subtotal: 19000, descuentoTipo: 'fijo', descuentoValor: 1000, descripcion: 'Pintura puerta' },
  ];

  it.each(['work-order', 'quotation'] as const)('agrupa %s sin alterar descuentos, IVA ni las hojas legales', (type) => {
    const workOrder: WorkOrder = { ...mockWorkOrder, items: items(), descuentoTipo: 'porcentaje', descuentoValor: 10 };
    const quotation: Quotation = { ...mockQuotation, items: items(), subtotal: 60000, total: 50400, descuentoTipo: 'porcentaje', descuentoValor: 10 };
    const before = JSON.stringify({ workOrder, quotation });
    const view = render(<OfficialDocumentSheets type={type} workOrder={workOrder} quotation={quotation} measure={false} />);
    expect(Array.from(view.container.querySelectorAll('[data-document-division]')).map((row) => row.getAttribute('data-document-division'))).toEqual(['DP', 'ACC', 'MEC']);
    for (const [division, amount] of [['DP', 19000], ['ACC', 27000], ['MEC', 10000]] as const) {
      expect(view.container.querySelector(`[data-document-subtotal="${division}"]`)).toHaveTextContent(formatClp(amount));
    }
    expect(view.container).toHaveTextContent('$50.400');
    expect(view.container).toHaveTextContent('$9.576');
    expect(view.container).toHaveTextContent('$59.976');
    expect(view.container).toHaveTextContent('antes del descuento general e IVA');
    expect(view.container.querySelectorAll('.pdf-paper-sheet')).toHaveLength(type === 'work-order' ? 2 : 1);
    if (type === 'work-order') expect(view.container).toHaveTextContent('CONDICIONES GENERALES DEL SERVICIO');
    expect(JSON.stringify({ workOrder, quotation })).toBe(before);
  });

  it('clasifica documentos históricos sin división y no inventa áreas vacías', () => {
    const view = render(<OfficialDocumentSheets type="quotation" quotation={mockQuotation} measure={false} />);
    expect(Array.from(view.container.querySelectorAll('[data-document-division]')).map((row) => row.getAttribute('data-document-division'))).toEqual(['ACC', 'MEC']);
    expect(view.container.querySelector('[data-document-subtotal="ACC"]')).toHaveTextContent('$15.000');
    expect(view.container.querySelector('[data-document-subtotal="MEC"]')).toHaveTextContent('$65.000');
  });

  it('repite el área al continuar página y muestra cada subtotal una sola vez junto a su último concepto', () => {
    const quotation: Quotation = { ...mockQuotation, items: Array.from({ length: 36 }, (_, index) => ({
      ...items()[index % 3], id: index + 1, descripcion: `Concepto ${index + 1}: ${'Revisión y reparación de la pieza. '.repeat(4)}`,
    })) };
    const pages = getQuotationDocumentPages(quotation);
    expect(pages.length).toBeGreaterThan(3);
    const rows = pages.flatMap((page) => page.rows);
    expect(rows.filter((row) => row.kind === 'item').map((row) => row.number)).toEqual(Array.from({ length: 36 }, (_, index) => index + 1));
    expect(rows.filter((row) => row.kind === 'subtotal').map((row) => row.division)).toEqual(['DP', 'ACC', 'MEC']);
    expect(rows.some((row) => row.kind === 'division' && row.continued)).toBe(true);
    for (const page of pages.filter((entry) => entry.items.length)) {
      expect(page.rows[0].kind).toBe('division');
      expect(page.rows[page.rows.length - 1].kind).not.toBe('division');
      page.rows.forEach((row, index) => {
        if (row.kind === 'subtotal') expect(page.rows[index - 1].kind).toBe('item');
      });
    }
    expect(pages.filter((page) => page.summary)).toHaveLength(1);
  });
});
