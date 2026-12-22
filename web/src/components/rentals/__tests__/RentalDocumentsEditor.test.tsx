import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RENTAL_DOCUMENT_LABELS } from '@unithor/shared';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { detail } from './phase5-fixtures';
import { cardPhoto, mockCardRaster, pickCard } from './rental-card-test-helpers';
import RentalDocumentsEditor from '../RentalDocumentsEditor';
import { rentalIdentityAttachment, rentalIdentityCaptureForDocument } from '../RentalIdentityScanner';

import type { RentalContractDetail, RentalDocumentType } from '@unithor/shared';

vi.mock('../../../hooks/useRentalConfiguration', () => ({
  useRentalResources: () => ({
    data: { items: [{ id: 2, activo: true, nombre: 'Manual de viaje', envios: [] }] }, isSuccess: true,
  }),
  rentalResourceFileUrl: (id: number) => `/api/rent-a-car/resources/${id}/file`,
}));
const callbacks = () => ({ onPick: vi.fn(), onClear: vi.fn(), onUpload: vi.fn(), onScan: vi.fn() });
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

  it.each([
    ['ci_frente', 'ci'], ['ci_reverso', 'ci'], ['pasaporte', 'pasaporte'],
    ['licencia_frente', 'licencia'], ['licencia_reverso', 'licencia'],
    ['licencia_extra_1', 'licencia'], ['licencia_extra_2', 'licencia'], ['licencia_extra_3', 'licencia'],
  ] as const)('conserva el destino de %s al pedir lectura desde Documentos', (type, tipo) => {
    const handlers = callbacks();
    const campos = { ...detail.campos, conductoresAdicionales: [
      { ...detail.campos.conductor, nombre: 'Adicional de prueba', documentoLicencia: 'licencia_extra_1' as const },
      { ...detail.campos.conductor, nombre: 'Segundo de prueba', documentoLicencia: 'licencia_extra_2' as const },
      { ...detail.campos.conductor, nombre: 'Tercero de prueba', documentoLicencia: 'licencia_extra_3' as const },
    ] };
    render(<RentalDocumentsEditor detail={{ ...detail, campos }} canEdit canExport={false} pending={null} files={{}} errors={{}} {...handlers} />);
    const file = new File(['synthetic'], 'prueba.webp', { type: 'image/webp' });
    const source = type.endsWith('reverso') ? 'Cámara' : 'Archivo';
    fireEvent.change(screen.getByLabelText(`${source} · ${RENTAL_DOCUMENT_LABELS[type]}`), { target: { files: [file] } });
    expect(handlers.onPick).toHaveBeenCalledWith(type, file);
    expect(handlers.onScan).toHaveBeenCalledOnce();
    expect(handlers.onScan).toHaveBeenCalledWith({ file, tipo, attachmentType: type });
    expect(rentalIdentityAttachment(handlers.onScan.mock.calls[0][0])).toBe(type);
    expect(handlers.onUpload).not.toHaveBeenCalled();
  });

  it('solo solicita lectura para archivos de identidad válidos y con permiso de edición', () => {
    const handlers = callbacks();
    render(<RentalDocumentsEditor detail={{ ...detail, maxFileSizeMb: 1 }} canEdit canExport={false} pending={null}
      files={{}} errors={{}} canEditType={(type) => type !== 'pasaporte'} {...handlers} />);
    expect(screen.queryByLabelText('Archivo · Pasaporte')).not.toBeInTheDocument();
    const input = screen.getByLabelText('Archivo · Cédula de identidad · Frente');
    for (const file of [
      new File(['txt'], 'doc.txt', { type: 'text/plain' }), new File([], 'vacio.jpg', { type: 'image/jpeg' }),
      new File(['x'], 'doc.gif', { type: 'image/gif' }), new File([new Uint8Array(1024 * 1024 + 1)], 'grande.png', { type: 'image/png' }),
    ]) fireEvent.change(input, { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText('Archivo · Contrato firmado'), { target: { files: [cardPhoto()] } });
    expect(handlers.onPick).toHaveBeenCalledTimes(5);
    expect(handlers.onScan).not.toHaveBeenCalled();
    const file = new File(['pdf'], 'doc.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [file] } });
    expect(handlers.onScan).toHaveBeenCalledWith({ tipo: 'ci', attachmentType: 'ci_frente', file });
    expect(rentalIdentityCaptureForDocument('tarjeta_credito', cardPhoto())).toBeUndefined();
    expect(rentalIdentityCaptureForDocument('garantia_voucher', cardPhoto())).toBeUndefined();
  });

  it.each(['application/pdf', 'image/png'])('mantiene el voucher fuera del lector de identidad %s', (mime) => {
    const handlers = callbacks();
    render(<RentalDocumentsEditor detail={detail} canEdit canExport={false} pending={null} files={{}} errors={{}} {...handlers} />);
    const input = screen.getByLabelText('Archivo · Voucher de garantía');
    expect(input).toHaveAttribute('accept', 'application/pdf,image/jpeg,image/png,image/webp');
    const file = new File(['voucher'], 'voucher', { type: mime });
    fireEvent.change(input, { target: { files: [file] } });
    expect(handlers.onPick).toHaveBeenCalledOnce();
    expect(handlers.onPick).toHaveBeenCalledWith('garantia_voucher', file);
    expect(handlers.onScan).not.toHaveBeenCalled();
  });

  it('muestra el JPEG emitido y sólo entonces permite Adjuntar por el flujo existente', async () => {
    const handlers = callbacks();
    function Workspace() {
      const [files, setFiles] = useState<Partial<Record<RentalDocumentType, File>>>({});
      return <RentalDocumentsEditor detail={detail} canEdit canExport={false} pending={null} files={files} errors={{}}
        onPick={(type, file) => { handlers.onPick(type, file); setFiles((current) => ({ ...current, [type]: file })); }}
        onClear={(type) => { handlers.onClear(type); setFiles((current) => ({ ...current, [type]: undefined })); }}
        onUpload={handlers.onUpload} onScan={handlers.onScan} />;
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
    expect(handlers.onScan).not.toHaveBeenCalled();
    const preview = await screen.findByAltText('Vista previa de la foto');
    expect(raster.urls.get(preview.getAttribute('src')!)).toBe(processed);
    expect(handlers.onUpload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar' }));
    expect(handlers.onUpload).toHaveBeenCalledOnce();
    expect(handlers.onUpload).toHaveBeenCalledWith('tarjeta_credito');
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith(raster.images[0].src));
  });
});
