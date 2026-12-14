import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RENTAL_DOCUMENT_LABELS } from '@unithor/shared';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { detail } from './phase5-fixtures';
import { cardPhoto, mockCardRaster, pickCard } from './rental-card-test-helpers';
import RentalDocumentsEditor from '../RentalDocumentsEditor';

import type { RentalContractDetail, RentalDocumentType } from '@unithor/shared';

vi.mock('../../../hooks/useRentalConfiguration', () => ({
  useRentalResources: () => ({
    data: { items: [{ id: 2, activo: true, nombre: 'Manual de viaje', envios: [] }] }, isSuccess: true,
  }),
  rentalResourceFileUrl: (id: number) => `/api/rent-a-car/resources/${id}/file`,
}));
const callbacks = () => ({ onPick: vi.fn(), onClear: vi.fn(), onUpload: vi.fn() });
const privateTypes: RentalDocumentType[] = ['tarjeta_credito', 'garantia_voucher', 'contrato_firmado', 'ci_frente', 'ci_reverso', 'licencia_frente', 'licencia_reverso', 'pasaporte', 'licencia_extra_1'];
const savedDetail = (): RentalContractDetail => ({
  ...detail,
  documentos: [...privateTypes, 'manual' as const].map((tipo) => ({
    tipo, mimeType: 'image/jpeg', sizeBytes: 100, revision: 1, updatedAt: '2026-12-01T12:00:00Z',
  })),
});

describe('Documentos · permisos privados y adjunto enmascarado', () => {
  let raster: ReturnType<typeof mockCardRaster>;
  beforeEach(() => { raster = mockCardRaster(); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it.each([false, true])('oculta todos los privados, enlaces y selecciones sin edición aunque export=%s', (canExport) => {
    render(<RentalDocumentsEditor detail={savedDetail()} canEdit={false} canExport={canExport} pending={null}
      files={{ tarjeta_credito: cardPhoto(), manual: cardPhoto() }} errors={{ tarjeta_credito: 'privado' }} {...callbacks()} />);
    privateTypes.forEach((type) => {
      expect(screen.queryByText(RENTAL_DOCUMENT_LABELS[type])).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: `Ver ${RENTAL_DOCUMENT_LABELS[type]}` })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Ver Manual' })).toHaveAttribute('href', '/api/rent-a-car/reservations/14/documents/manual');
    expect(screen.queryByRole('group', { name: 'Foto privada de tarjeta' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument(); expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('agrupa por privacidad explícita y usa las rutas protegidas con edición', () => {
    render(<RentalDocumentsEditor detail={savedDetail()} canEdit canExport={false} pending={null} files={{}} errors={{}} {...callbacks()} />);
    const section = screen.getByRole('heading', { name: 'Documentos privados del arrendatario' }).closest('section')!;
    privateTypes.forEach((type) => {
      expect(within(section).getByText(RENTAL_DOCUMENT_LABELS[type])).toBeInTheDocument();
      expect(within(section).getByRole('link', { name: `Ver ${RENTAL_DOCUMENT_LABELS[type]}` }))
        .toHaveAttribute('href', `/api/rent-a-car/reservations/14/documents/${type}`);
    });
    expect(within(section).queryByText('Manual')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /PAN|CVV/ })).not.toBeInTheDocument();
  });

  it('selecciona documentos de la biblioteca sin habilitar una carga general', () => {
    const onSelect = vi.fn();
    render(<RentalDocumentsEditor detail={detail} canEdit canExport={false} pending={null} files={{}} errors={{}}
      selected={[]} onSelect={onSelect} {...callbacks()} />);
    const section = screen.getByRole('heading', { name: 'Documentos del arriendo' }).closest('section')!;
    fireEvent.change(within(section).getByRole('combobox'), { target: { value: '2' } });
    expect(onSelect).toHaveBeenCalledWith([2]);
    expect(within(section).queryByText('Tomar foto')).not.toBeInTheDocument();
  });

  it.each(['application/pdf', 'image/png'])('mantiene el voucher como adjunto genérico %s', (mime) => {
    const handlers = callbacks();
    render(<RentalDocumentsEditor detail={detail} canEdit canExport={false} pending={null} files={{}} errors={{}} {...handlers} />);
    const input = screen.getByLabelText('Archivo · Voucher de garantía');
    expect(input).toHaveAttribute('accept', 'application/pdf,image/jpeg,image/png,image/webp');
    const file = new File(['voucher'], 'voucher', { type: mime });
    fireEvent.change(input, { target: { files: [file] } });
    expect(handlers.onPick).toHaveBeenCalledOnce();
    expect(handlers.onPick).toHaveBeenCalledWith('garantia_voucher', file);
  });

  it('muestra el JPEG emitido y sólo entonces permite Adjuntar por el flujo existente', async () => {
    const handlers = callbacks();
    function Workspace() {
      const [files, setFiles] = useState<Partial<Record<RentalDocumentType, File>>>({});
      return <RentalDocumentsEditor detail={detail} canEdit canExport={false} pending={null} files={files} errors={{}}
        onPick={(type, file) => { handlers.onPick(type, file); setFiles((current) => ({ ...current, [type]: file })); }}
        onClear={(type) => { handlers.onClear(type); setFiles((current) => ({ ...current, [type]: undefined })); }}
        onUpload={handlers.onUpload} />;
    }
    render(<Workspace />);
    const original = pickCard(); raster.load();
    expect(handlers.onPick).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Adjuntar' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Confirmo que la imagen/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Preparar imagen enmascarada' }));
    await screen.findByText('tarjeta-enmascarada.jpg');
    const [type, processed] = handlers.onPick.mock.calls[0];
    expect(type).toBe('tarjeta_credito'); expect(processed).not.toBe(original);
    const preview = await screen.findByAltText('Vista previa de la foto');
    expect(raster.urls.get(preview.getAttribute('src')!)).toBe(processed);
    expect(handlers.onUpload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar' }));
    expect(handlers.onUpload).toHaveBeenCalledOnce();
    expect(handlers.onUpload).toHaveBeenCalledWith('tarjeta_credito');
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith(raster.images[0].src));
  });
});
