import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import RentalGuaranteeEvidence from '../RentalGuaranteeEvidence';

import type { RentalContractDetail, RentalContractFields, RentalGuaranteeScanResult } from '@unithor/shared';
import type { ComponentProps } from 'react';

type Props = ComponentProps<typeof RentalGuaranteeEvidence>;
type CaptureProps = { maxFileSizeMb: number; disabled: boolean; onPick: (file: File) => void };
type PickerProps = { type: string; disabled: boolean; onPick: (file: File) => void };
const mocks = vi.hoisted(() => ({
  scan: vi.fn<(id: number | undefined, file: File, type: string, signal: AbortSignal) => Promise<RentalGuaranteeScanResult>>(),
  post: vi.fn(),
  capture: vi.fn<(props: CaptureProps) => void>(),
}));

vi.mock('../../../hooks/useRentalIdentityScan', () => ({ scanRentalGuarantee: mocks.scan }));
vi.mock('../../../lib/api', () => ({ api: { post: mocks.post } }));
vi.mock('../../../hooks/useRentalContracts', () => ({
  rentalDocumentUrl: (id: number, type: string) => `/private/reservations/${id}/${type}`,
}));
vi.mock('../../../lib/api-error', () => ({ getApiErrorMessage: (_cause: unknown, fallback: string) => fallback }));
vi.mock('../RentalCardCapture', () => ({ default: (props: CaptureProps) => {
  mocks.capture(props);
  return <div role="group" aria-label="Foto privada de tarjeta">
    {['Cámara', 'Galería'].map((label) => <button type="button" key={label} disabled={props.disabled}
      onClick={() => props.onPick(new File(['synthetic-masked-raster'], 'tarjeta-enmascarada.jpg', { type: 'image/jpeg' }))}>{label}</button>)}
  </div>;
} }));
vi.mock('../RentalDocumentsEditor', () => ({
  RentalDocumentPicker: ({ disabled, onPick }: PickerProps) => <>
    <input type="file" aria-label="Cámara · Voucher de garantía" capture="environment" disabled={disabled}
      onChange={(event) => { if (!disabled && event.target.files?.[0]) onPick(event.target.files[0]); }} />
    <input type="file" aria-label="Archivo · Voucher de garantía" disabled={disabled}
      onChange={(event) => { if (!disabled && event.target.files?.[0]) onPick(event.target.files[0]); }} />
  </>,
  RentalDocumentPreview: ({ file }: { file: File }) =>
    <img alt="Vista previa de la foto" src="blob:synthetic-evidence" data-file={file.name} />,
}));

const fields: RentalContractFields = {
  nombre: 'Cliente de prueba', rut: '', email: '', telefono: '', domicilio: '',
  conductor: { nombre: '', licencia: '', clase: '', vencimiento: '' }, conductoresAdicionales: [],
  kilometrajeSalida: null, combustibleSalida: '', montoGarantia: 100000, titularTarjeta: '',
  marcaTarjeta: '', bancoTarjeta: '', ultimosCuatro: '', autorizacion: '', notas: '', condiciones: '',
};
const detail: RentalContractDetail = {
  reserva: {
    id: 14, codigo: 'PRUEBA-14', fleetVehicleId: 8, estado: 'pendiente',
    retiroAt: '2026-12-15T12:00:00.000Z', devolucionAt: '2026-12-16T12:00:00.000Z',
    entregadoAt: null, devueltoAt: null, cierreDevolucion: null,
    deposito: null, depositoConfirmadoAt: null, depositoRechazado: null, createdAt: '2026-12-14T12:00:00.000Z',
    detalle: {
      origen: 'contrato_directo', nombre: 'Cliente de prueba', email: '', rut: '', telefono: '',
      patente: 'TEST-01', vehiculo: 'Vehículo de prueba', tipoVehiculo: 'Sedan',
      precioDiario: 47000, dias: 1, total: 47000, cargos: {}, lugarRetiro: '', lugarDevolucion: '', notas: '',
    },
  },
  campos: fields, revision: 1, updatedAt: null, documentos: [], maxFileSizeMb: 8,
};
const photo = (name = 'voucher.jpg') => new File(['synthetic-masked-voucher'], name, { type: 'image/jpeg' });
const maskedCard = () => new File(['synthetic-masked-raster'], 'tarjeta-enmascarada.jpg', { type: 'image/jpeg' });
const scanResult = (next: Partial<RentalGuaranteeScanResult> = {}): RentalGuaranteeScanResult => ({
  documento: 'voucher', titularTarjeta: 'Cliente de prueba', marcaTarjeta: 'Visa', bancoTarjeta: 'Banco de prueba',
  ultimosCuatro: '2345', montoGarantia: 100000, ...next,
});
const amountOnly = (amount: number | null) => scanResult({
  titularTarjeta: null, marcaTarjeta: null, bancoTarjeta: null, ultimosCuatro: null, montoGarantia: amount,
});
const baseProps = (next: Partial<Props> = {}): Props => ({
  detail, fields, files: {}, expectedName: 'Cliente de prueba', disabled: false,
  onPick: vi.fn(), onApply: vi.fn(), onBusy: vi.fn(), ...next,
});
const confirmation = () => screen.getByRole('checkbox', { name: /Confirmo que el voucher/ });
const voucherButton = () => screen.getByRole('button', { name: 'Leer voucher con IA' });
const startVoucher = () => { fireEvent.click(confirmation()); fireEvent.click(voucherButton()); };
function deferred() {
  let resolve!: (result: RentalGuaranteeScanResult) => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<RentalGuaranteeScanResult>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function savedVoucher(estado: 'pendiente' | 'coincide' | 'diferente' | 'ilegible', amount: number | null, revision = 3): RentalContractDetail {
  return { ...detail,
    documentos: [{ tipo: 'garantia_voucher', mimeType: 'image/jpeg', revision: 3, sizeBytes: 20, updatedAt: '2026-12-15T12:00:00Z' }],
    garantia: { estado: 'pendiente', retenidaAt: null, liberadaAt: null, monto: 100000,
      voucher: { estado, montoLeido: amount, revisionDocumento: revision } },
  };
}

beforeEach(() => {
  vi.clearAllMocks(); mocks.scan.mockReset();
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network in component unit test'); }));
  vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(() => { throw new Error('Unexpected XHR in component unit test'); });
});
afterEach(() => {
  cleanup();
  expect(fetch).not.toHaveBeenCalled(); expect(XMLHttpRequest.prototype.send).not.toHaveBeenCalled();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('RentalGuaranteeEvidence · UI compacta', () => {
  it('ubica tarjeta y children en la fila superior, con voucher debajo y sin títulos repetidos', () => {
    const view = render(<RentalGuaranteeEvidence {...baseProps()}><label>Titular<input /></label></RentalGuaranteeEvidence>);
    const card = screen.getByRole('region', { name: 'Tarjeta de crédito o débito' });
    const row = card.parentElement!;
    expect(row).toHaveClass('rental-guarantee-with-fields');
    expect(row.firstElementChild).toBe(card);
    expect(row.lastElementChild).toContainElement(screen.getByLabelText('Titular'));
    expect(row.nextElementSibling).toBe(screen.getByRole('region', { name: 'Voucher de garantía' }));
    expect(screen.getAllByRole('heading').map((node) => node.textContent)).toEqual(['Tarjeta', 'Voucher']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    view.rerender(<RentalGuaranteeEvidence {...baseProps()} />);
    expect(card.parentElement).not.toHaveClass('rental-guarantee-with-fields');
    expect(view.container.querySelector('.rental-guarantee-fields')).toBeNull();
  });

  it.each(['Cámara', 'Galería'])('delega %s en RentalCardCapture y solo propaga su archivo enmascarado', (name) => {
    const props = baseProps();
    render(<RentalGuaranteeEvidence {...props} />);
    expect(mocks.capture.mock.calls.at(-1)![0]).toMatchObject({ disabled: false, maxFileSizeMb: 8 });
    fireEvent.click(screen.getByRole('button', { name }));
    expect(props.onPick).toHaveBeenCalledOnce(); expect(props.onPick).toHaveBeenCalledWith('tarjeta_credito', expect.any(File));
    expect(vi.mocked(props.onPick).mock.calls[0][1].name).toBe('tarjeta-enmascarada.jpg');
    expect(mocks.scan).not.toHaveBeenCalled(); expect(props.onApply).not.toHaveBeenCalled();
  });

  it.each(['Cámara · Voucher de garantía', 'Archivo · Voucher de garantía'])('conserva picker %s sin lectura ni guardado automáticos', (label) => {
    const props = baseProps(); const file = photo();
    render(<RentalGuaranteeEvidence {...props} />);
    fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });
    expect(props.onPick).toHaveBeenCalledOnce(); expect(props.onPick).toHaveBeenCalledWith('garantia_voucher', file);
    expect(mocks.scan).not.toHaveBeenCalled(); expect(props.onApply).not.toHaveBeenCalled();
  });

  it('muestra previews guardados con enlaces privados existentes y suprime el guardado al reemplazar', () => {
    const saved: RentalContractDetail = { ...savedVoucher('coincide', 100000), documentos: [
      ...savedVoucher('coincide', 100000).documentos,
      { tipo: 'tarjeta_credito', mimeType: 'image/jpeg', revision: 1, sizeBytes: 20, updatedAt: '2026-12-15T12:00:00Z' },
    ] };
    const props = baseProps({ detail: saved });
    const view = render(<RentalGuaranteeEvidence {...props} />);
    for (const [type, label] of [['tarjeta_credito', 'Tarjeta de crédito o débito'], ['garantia_voucher', 'Voucher de garantía']]) {
      expect(screen.getByRole('img', { name: `Vista previa · ${label}` })).toHaveAttribute('src', `/private/reservations/14/${type}`);
      expect(screen.getByRole('link', { name: `Ver ${label.toLowerCase()}` })).toHaveAttribute('href', `/private/reservations/14/${type}`);
      expect(screen.getByRole('link', { name: `Ver ${label.toLowerCase()}` })).toHaveAttribute('rel', 'noopener noreferrer');
    }
    view.rerender(<RentalGuaranteeEvidence {...props} files={{ garantia_voucher: photo('replacement.jpg') }} />);
    expect(screen.queryByRole('img', { name: 'Vista previa · Voucher de garantía' })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Vista previa de la foto' })).toHaveAttribute('data-file', 'replacement.jpg');
    expect(screen.queryByText(/Voucher guardado:/)).not.toBeInTheDocument();
  });

  it('mantiene enlace a PDF guardado sin tratarlo como imagen ni ofrecer lectura IA', () => {
    const saved = savedVoucher('pendiente', null);
    saved.documentos[0].mimeType = 'application/pdf';
    render(<RentalGuaranteeEvidence {...baseProps({ detail: saved, files: { garantia_voucher: new File(['synthetic-pdf'], 'voucher.pdf', { type: 'application/pdf' }) } })} />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument(); expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Leer voucher/ })).not.toBeInTheDocument();
    cleanup(); render(<RentalGuaranteeEvidence {...baseProps({ detail: saved })} />);
    expect(screen.getByRole('link', { name: 'Ver voucher de garantía' })).toHaveAttribute('href', '/private/reservations/14/garantia_voucher');
  });

  it('exige confirmación del archivo exacto y vuelve a exigirla al reemplazarlo', async () => {
    const file = photo(); const props = baseProps({ files: { garantia_voucher: file } });
    mocks.scan.mockResolvedValue(amountOnly(100000));
    const view = render(<RentalGuaranteeEvidence {...props} />);
    expect(voucherButton()).toBeDisabled(); fireEvent.click(voucherButton()); expect(mocks.scan).not.toHaveBeenCalled();
    startVoucher(); await screen.findByText(/Voucher leído:.*coincide/);
    expect(mocks.scan).toHaveBeenCalledOnce(); expect(mocks.scan).toHaveBeenCalledWith(14, file, 'voucher', expect.any(AbortSignal));
    view.rerender(<RentalGuaranteeEvidence {...props} files={{ garantia_voucher: photo() }} />);
    expect(confirmation()).not.toBeChecked(); expect(voucherButton()).toBeDisabled();
    expect(screen.queryByText(/Voucher leído:/)).not.toBeInTheDocument();
  });
});

describe('RentalGuaranteeEvidence · lectura automática', () => {
  it.each([
    [undefined, '/rent-a-car/contracts/guarantee/scan'],
    [14, '/rent-a-car/reservations/14/guarantee/scan'],
  ] as const)('envía solo archivo, tipo y confirmación con reserva %s', async (id, url) => {
    const { scanRentalGuarantee } = await vi.importActual<typeof import('../../../hooks/useRentalIdentityScan')>(
      '../../../hooks/useRentalIdentityScan');
    const file = photo(); const { signal } = new AbortController();
    mocks.post.mockResolvedValueOnce({ data: scanResult() });
    expect(await scanRentalGuarantee(id, file, 'voucher', signal)).toEqual(scanResult());
    expect(mocks.post).toHaveBeenCalledWith(url, expect.any(FormData), { signal, timeout: 50_000 });
    expect(Object.fromEntries(mocks.post.mock.calls[0][1] as FormData)).toEqual({ file, tipo: 'voucher', masked: '1' });
  });

  it('sin reserva espera el JPEG enmascarado aceptado por el padre y conserva cambios durante la lectura', async () => {
    const work = deferred(); mocks.scan.mockReturnValue(work.promise);
    const props = baseProps({ detail: undefined, autoFill: true, fields: { ...fields, bancoTarjeta: 'Mi banco' } });
    const view = render(<RentalGuaranteeEvidence {...props} />);
    expect(mocks.capture.mock.calls.at(-1)![0].maxFileSizeMb).toBe(10);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cámara' }));
    const file = vi.mocked(props.onPick).mock.calls[0][1];
    expect(mocks.scan).not.toHaveBeenCalled();
    const files = { tarjeta_credito: file };
    view.rerender(<RentalGuaranteeEvidence {...props} files={files} />);
    await waitFor(() => expect(mocks.scan).toHaveBeenCalledWith(undefined, file, 'tarjeta_enmascarada', expect.any(AbortSignal)));
    const latest = vi.fn();
    view.rerender(<RentalGuaranteeEvidence {...props} files={files} disabled onApply={latest}
      fields={{ ...props.fields, marcaTarjeta: 'Edición reciente' }} />);
    await act(async () => { work.resolve(scanResult({ documento: 'tarjeta_enmascarada', montoGarantia: 987654 })); });
    expect(latest).toHaveBeenCalledOnce();
    expect(latest).toHaveBeenCalledWith({ titularTarjeta: 'Cliente de prueba', ultimosCuatro: '2345' });
    expect(props.onApply).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Marca, Banco');
    expect(screen.queryByText(/987.654/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aplicar datos revisados' })).toBeDisabled();
    expect(mocks.scan).toHaveBeenCalledOnce();
  });

  it('confirma campo a campo y descarta la selección si el valor cambia antes de aplicar', async () => {
    const props = baseProps({ autoFill: true, files: { tarjeta_credito: maskedCard() },
      fields: { ...fields, titularTarjeta: 'Cliente de prueba', bancoTarjeta: 'Otro banco', marcaTarjeta: 'Otra', ultimosCuatro: '2345' } });
    mocks.scan.mockResolvedValue(scanResult({ documento: 'tarjeta_enmascarada' }));
    const view = render(<RentalGuaranteeEvidence {...props} />);
    const apply = await screen.findByRole('button', { name: 'Aplicar datos revisados' });
    const bank = screen.getByRole('checkbox', { name: 'Reemplazar Banco' });
    expect(apply).toBeDisabled(); expect(bank).not.toBeChecked();
    expect(props.onApply).not.toHaveBeenCalled();
    fireEvent.click(bank); expect(apply).toBeEnabled();
    view.rerender(<RentalGuaranteeEvidence {...props} fields={{ ...props.fields, bancoTarjeta: 'Edición posterior' }} />);
    expect(bank).not.toBeChecked(); expect(apply).toBeDisabled();
    view.rerender(<RentalGuaranteeEvidence {...props} />);
    expect(bank).not.toBeChecked(); expect(apply).toBeDisabled();
    fireEvent.click(apply); expect(props.onApply).not.toHaveBeenCalled();
    fireEvent.click(bank); fireEvent.click(apply);
    expect(props.onApply).toHaveBeenCalledOnce();
    expect(props.onApply).toHaveBeenCalledWith({ bancoTarjeta: 'Banco de prueba' });
    expect(mocks.scan).toHaveBeenCalledOnce();
  });

  it('lee una sola vez la tarjeta de Documentos, incluso con StrictMode y disabled controlado por onBusy', async () => {
    const card = maskedCard(); const voucher = photo();
    const apply = vi.fn();
    mocks.scan.mockResolvedValue(scanResult({ documento: 'tarjeta_enmascarada' }));
    function Parent({ locked }: { locked: boolean }) {
      const [busy, setBusy] = useState(false);
      return <RentalGuaranteeEvidence {...baseProps({ files: { tarjeta_credito: card, garantia_voucher: voucher },
        autoFill: true, onApply: apply, disabled: busy || locked, onBusy: setBusy })} />;
    }
    const view = render(<StrictMode><Parent locked /></StrictMode>);
    expect(mocks.scan).not.toHaveBeenCalled();
    view.rerender(<StrictMode><Parent locked={false} /></StrictMode>);
    await screen.findByRole('group', { name: 'Datos leídos de tarjeta' });
    view.rerender(<StrictMode><Parent locked={false} /></StrictMode>);
    expect(mocks.scan).toHaveBeenCalledOnce();
    expect(mocks.scan).toHaveBeenCalledWith(14, card, 'tarjeta_enmascarada', expect.any(AbortSignal));
    expect(confirmation()).not.toBeChecked(); expect(voucherButton()).toBeDisabled();
    expect(apply).toHaveBeenCalledWith({ titularTarjeta: 'Cliente de prueba', marcaTarjeta: 'Visa',
      bancoTarjeta: 'Banco de prueba', ultimosCuatro: '2345' });
  });

  it('no envía originales, formatos no admitidos, archivos vacíos ni fotos privadas ya guardadas', async () => {
    const props = baseProps({ autoFill: true, detail: savedVoucher('coincide', 100000) });
    const view = render(<RentalGuaranteeEvidence {...props} />);
    for (const file of [photo('original.jpg'), new File(['pdf'], 'card.pdf', { type: 'application/pdf' }),
      new File([], 'tarjeta-enmascarada.jpg', { type: 'image/jpeg' }),
      new File(['svg'], 'tarjeta-enmascarada.jpg', { type: 'image/svg+xml' })]) {
      view.rerender(<RentalGuaranteeEvidence {...props} files={{ tarjeta_credito: file }} />);
      await act(async () => {});
      expect(screen.queryByRole('button', { name: /Leer tarjeta/ })).not.toBeInTheDocument();
    }
    expect(mocks.scan).not.toHaveBeenCalled();
  });

  it('confirma el voucher exacto, notifica al padre y revoca al desmarcar, reemplazar o quitar la foto', async () => {
    const first = photo(); const second = photo(); const onVoucherReviewed = vi.fn();
    const props = baseProps({ detail: undefined, autoFill: true, onVoucherReviewed, files: { garantia_voucher: first } });
    mocks.scan.mockResolvedValue(amountOnly(120000));
    const view = render(<RentalGuaranteeEvidence {...props} />);
    expect(mocks.scan).not.toHaveBeenCalled(); expect(onVoucherReviewed).not.toHaveBeenCalled();
    fireEvent.click(confirmation());
    expect(onVoucherReviewed.mock.calls[0][0]).toBe(first);
    await screen.findByText(/Voucher leído:.*120.000.*difiere/);
    expect(mocks.scan).toHaveBeenCalledWith(undefined, first, 'voucher', expect.any(AbortSignal));
    expect(props.onApply).not.toHaveBeenCalled();
    fireEvent.click(confirmation());
    expect(screen.queryByText(/Voucher leído/)).not.toBeInTheDocument();
    expect(onVoucherReviewed).toHaveBeenLastCalledWith(undefined);
    fireEvent.click(confirmation()); await screen.findByText(/Voucher leído/);
    view.rerender(<RentalGuaranteeEvidence {...props} files={{ garantia_voucher: second }} />);
    expect(onVoucherReviewed).toHaveBeenLastCalledWith(undefined);
    expect(confirmation()).not.toBeChecked(); expect(mocks.scan).toHaveBeenCalledTimes(2);
    fireEvent.click(confirmation()); await screen.findByText(/Voucher leído/);
    expect(onVoucherReviewed.mock.calls.at(-1)![0]).toBe(second);
    view.rerender(<RentalGuaranteeEvidence {...props} files={{}} />);
    expect(onVoucherReviewed).toHaveBeenLastCalledWith(undefined);
    expect(onVoucherReviewed).toHaveBeenCalledTimes(6);
  });

  it('ignora PAN, código de seguridad, datos fuera de esquema, autorización y monto al completar desde el voucher', async () => {
    const props = baseProps({ autoFill: true, files: { garantia_voucher: photo() } });
    const response = { ...scanResult({ titularTarjeta: 'CVV 555', bancoTarjeta: '4111 1111 1111 1111',
      marcaTarjeta: '  Visa  ', ultimosCuatro: '4111111111111111' }), autorizacion: 'secret', retenida: true };
    mocks.scan.mockResolvedValue(response);
    render(<RentalGuaranteeEvidence {...props} />); fireEvent.click(confirmation());
    await screen.findByText(/Voucher leído:.*coincide/);
    expect(props.onApply).toHaveBeenCalledWith({ marcaTarjeta: 'Visa' });
    expect(document.body).not.toHaveTextContent(/4111|555|secret|retenida/);
  });

  it.each([
    { next: { titularTarjeta: 'Otra persona' }, warning: /El titular leído no coincide/ },
    { next: { ultimosCuatro: '5678' }, warning: /La lectura difiere.*Últimos cuatro/ },
    { next: { documento: 'desconocido' }, warning: /No se pudo leer el monto/ },
  ] as const)('no mezcla tarjetas o titulares en conflicto ni acepta documentos desconocidos ($warning)', async ({ next, warning }) => {
    const props = baseProps({ autoFill: true, files: { garantia_voucher: photo() }, fields: { ...fields, ultimosCuatro: '2345' } });
    mocks.scan.mockResolvedValue(scanResult(next));
    render(<RentalGuaranteeEvidence {...props} />); fireEvent.click(confirmation());
    expect(await screen.findByRole('alert')).toHaveTextContent(warning);
    expect(props.onApply).not.toHaveBeenCalled();
  });

  it('no reintenta solo tras error o cancelación y descarta respuestas tardías de un archivo reemplazado', async () => {
    const first = deferred(); const second = deferred();
    mocks.scan.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(scanResult({ documento: 'tarjeta_enmascarada' }));
    const props = baseProps({ detail: undefined, autoFill: true, files: { tarjeta_credito: maskedCard() } });
    const view = render(<StrictMode><RentalGuaranteeEvidence {...props} /></StrictMode>);
    await screen.findByRole('button', { name: 'Cancelar lectura' });
    expect(mocks.scan).toHaveBeenCalledOnce();
    const next = { tarjeta_credito: maskedCard() };
    view.rerender(<StrictMode><RentalGuaranteeEvidence {...props} files={next} /></StrictMode>);
    await waitFor(() => expect(mocks.scan).toHaveBeenCalledTimes(2));
    expect(mocks.scan.mock.calls[0][3].aborted).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar lectura' }));
    expect(mocks.scan.mock.calls[1][3].aborted).toBe(true);
    await act(async () => {
      first.resolve(scanResult({ documento: 'tarjeta_enmascarada' }));
      second.resolve(scanResult({ documento: 'tarjeta_enmascarada' }));
    });
    expect(mocks.scan).toHaveBeenCalledTimes(2); expect(props.onApply).not.toHaveBeenCalled();
    const retry = () => fireEvent.click(screen.getByRole('button', { name: 'Leer tarjeta enmascarada con IA' }));
    retry(); await screen.findByRole('alert');
    expect(mocks.scan).toHaveBeenCalledTimes(3);
    retry(); await waitFor(() => expect(props.onApply).toHaveBeenCalledOnce());
    expect(mocks.scan).toHaveBeenCalledTimes(4); expect(props.onBusy).toHaveBeenLastCalledWith(false);
  });

  it('descarta la lectura en curso si la garantía pasa a retenida', async () => {
    const work = deferred(); mocks.scan.mockReturnValue(work.promise);
    const props = baseProps({ autoFill: true, files: { tarjeta_credito: maskedCard() } });
    const view = render(<RentalGuaranteeEvidence {...props} />);
    await screen.findByRole('button', { name: 'Cancelar lectura' });
    const saved = savedVoucher('coincide', 100000);
    view.rerender(<RentalGuaranteeEvidence {...props} detail={{ ...saved, garantia: { ...saved.garantia!, estado: 'retenida' } }} />);
    expect(mocks.scan.mock.calls[0][3].aborted).toBe(true);
    await act(async () => { work.resolve(scanResult({ documento: 'tarjeta_enmascarada' })); });
    expect(props.onApply).not.toHaveBeenCalled();
    expect(props.onBusy).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Leer tarjeta enmascarada con IA' })).toBeDisabled();
  });
});

describe('RentalGuaranteeEvidence · datos permitidos y comparación', () => {
  it.each(['garantia_voucher', 'tarjeta_credito'] as const)('aplica exclusivamente los cuatro campos de tarjeta desde %s, aunque la IA devuelva monto y claves extra', async (type) => {
    const props = baseProps({ files: { [type]: type === 'tarjeta_credito' ? maskedCard() : photo() } });
    const response = { ...scanResult({ documento: type === 'tarjeta_credito' ? 'tarjeta_enmascarada' : 'voucher' }),
      pan: 'synthetic-private-pan', cvv: 'synthetic-private-cvv', autorizacion: 'unexpected' };
    mocks.scan.mockResolvedValue(response);
    render(<RentalGuaranteeEvidence {...props} />);
    if (type === 'garantia_voucher') startVoucher();
    else fireEvent.click(screen.getByRole('button', { name: 'Leer tarjeta enmascarada con IA' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar datos revisados' }));
    expect(props.onApply).toHaveBeenCalledOnce(); expect(props.onApply).toHaveBeenCalledWith({
      titularTarjeta: 'Cliente de prueba', marcaTarjeta: 'Visa', bancoTarjeta: 'Banco de prueba', ultimosCuatro: '2345',
    });
    expect(document.body).not.toHaveTextContent('synthetic-private-pan'); expect(document.body).not.toHaveTextContent('synthetic-private-cvv');
    expect(screen.queryByRole('button', { name: 'Aplicar datos revisados' })).not.toBeInTheDocument();
    expect(fields.montoGarantia).toBe(100000);
  });

  it('rechaza un PAN completo en ultimosCuatro sin mostrarlo ni aplicarlo', async () => {
    const props = baseProps({ files: { tarjeta_credito: maskedCard() } });
    mocks.scan.mockResolvedValue(scanResult({ documento: 'tarjeta_enmascarada', ultimosCuatro: '4111111111111111', montoGarantia: 250000 }));
    render(<RentalGuaranteeEvidence {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Leer tarjeta enmascarada con IA' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar datos revisados' }));
    expect(props.onApply).toHaveBeenCalledOnce();
    expect(props.onApply).toHaveBeenCalledWith({ titularTarjeta: 'Cliente de prueba', marcaTarjeta: 'Visa', bancoTarjeta: 'Banco de prueba' });
    expect(document.body).not.toHaveTextContent('4111111111111111'); expect(document.body).not.toHaveTextContent('250.000');
    expect(screen.queryByText(/Voucher leído:/)).not.toBeInTheDocument();
  });

  it.each([
    { amount: 100000, role: 'status', text: /Voucher leído:.*coincide con la garantía/ },
    { amount: 150000, role: 'alert', text: /Voucher leído:.*150.000.*difiere.*100.000/ },
    { amount: null, role: 'alert', text: /No se pudo leer el monto del voucher/ },
  ])('compara el monto $amount sin ofrecer aplicarlo cuando no hay datos de tarjeta', async ({ amount, role, text }) => {
    const props = baseProps({ files: { garantia_voucher: photo() } });
    mocks.scan.mockResolvedValue(amountOnly(amount));
    render(<RentalGuaranteeEvidence {...props} />); startVoucher();
    expect(await screen.findByRole(role)).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: 'Aplicar datos revisados' })).not.toBeInTheDocument();
    expect(props.onApply).not.toHaveBeenCalled(); expect(props.onPick).not.toHaveBeenCalled();
    expect(screen.queryByRole('checkbox', { name: /retenida/ })).not.toBeInTheDocument();
  });

  it('mantiene la comparación tras aplicar y la recalcula ante cambios del monto del padre', async () => {
    const props = baseProps({ files: { garantia_voucher: photo() } }); mocks.scan.mockResolvedValue(scanResult());
    const view = render(<RentalGuaranteeEvidence {...props} />); startVoucher();
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar datos revisados' }));
    expect(screen.getByRole('status')).toHaveTextContent(/coincide/);
    view.rerender(<RentalGuaranteeEvidence {...props} fields={{ ...fields, montoGarantia: 200000 }} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/difiere.*200.000/);
    expect(props.onApply).toHaveBeenCalledOnce();
    view.rerender(<RentalGuaranteeEvidence {...props} fields={{ ...fields, montoGarantia: null }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Configura la garantía de esta categoría.');
  });

  it('mantiene la comparación del voucher al leer la tarjeta y no usa el monto devuelto por la tarjeta', async () => {
    mocks.scan.mockResolvedValueOnce(amountOnly(100000)).mockResolvedValueOnce(scanResult({ documento: 'tarjeta_enmascarada', montoGarantia: 777000 }));
    render(<RentalGuaranteeEvidence {...baseProps({ files: { garantia_voucher: photo(), tarjeta_credito: maskedCard() } })} />);
    startVoucher(); await screen.findByText(/Voucher leído:.*coincide/);
    fireEvent.click(screen.getByRole('button', { name: 'Leer tarjeta enmascarada con IA' }));
    await screen.findByRole('group', { name: 'Datos leídos de tarjeta' });
    expect(screen.getByRole('status')).toHaveTextContent(/Voucher leído:.*100.000.*coincide/);
    expect(document.body).not.toHaveTextContent('777.000');
  });

  it.each([
    { state: 'coincide', amount: 100000, role: 'status', text: /Voucher guardado:.*coincide/ },
    { state: 'diferente', amount: 120000, role: 'alert', text: /Voucher guardado:.*difiere/ },
    { state: 'ilegible', amount: null, role: 'alert', text: /No se pudo leer el monto del voucher/ },
    { state: 'pendiente', amount: null, role: 'status', text: /verificación pendiente/ },
  ] as const)('muestra la verificación $state del voucher guardado sin ejecutar IA', ({ state, amount, role, text }) => {
    render(<RentalGuaranteeEvidence {...baseProps({ detail: savedVoucher(state, amount) })} />);
    expect(screen.getByRole(role)).toHaveTextContent(text); expect(mocks.scan).not.toHaveBeenCalled();
  });

  it('descarta una verificación guardada de otra revisión y exige esperar la actual', () => {
    render(<RentalGuaranteeEvidence {...baseProps({ detail: savedVoucher('coincide', 100000, 2) })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Voucher guardado: verificación pendiente.');
    expect(screen.queryByText(/coincide con la garantía/)).not.toBeInTheDocument();
  });

  it('conserva avisos reales de titular y diferencias, sin pedir titular cuando solo se lee un monto', async () => {
    mocks.scan.mockResolvedValue(scanResult({ titularTarjeta: 'Otra persona' }));
    render(<RentalGuaranteeEvidence {...baseProps({ files: { garantia_voucher: photo() }, fields: { ...fields, bancoTarjeta: 'Otro banco' } })} />);
    startVoucher();
    expect(await screen.findByText('El titular leído no coincide con el del documento de identidad.')).toHaveAttribute('role', 'alert');
    expect(screen.getByText(/La lectura difiere/)).toHaveTextContent('Banco');
    expect(screen.queryByText(/No se leyó un titular/)).not.toBeInTheDocument();
  });
});

describe('RentalGuaranteeEvidence · concurrencia, cancelación y disabled', () => {
  it('tolera disabled del padre durante la lectura que inició onBusy(true), bloquea doble solicitud y libera busy al terminar', async () => {
    const work = deferred(); mocks.scan.mockReturnValue(work.promise);
    const file = photo(); const apply = vi.fn();
    function Parent() {
      const [busy, setBusy] = useState(false);
      return <RentalGuaranteeEvidence {...baseProps({ files: { garantia_voucher: file }, onApply: apply, disabled: busy, onBusy: setBusy })} />;
    }
    render(<Parent />); startVoucher();
    const signal = mocks.scan.mock.calls[0][3];
    expect(signal.aborted).toBe(false); expect(confirmation()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Leyendo imagen…' })); expect(mocks.scan).toHaveBeenCalledOnce();
    await act(async () => { work.resolve(scanResult()); });
    expect(signal.aborted).toBe(false);
    const button = screen.getByRole('button', { name: 'Aplicar datos revisados' }); expect(button).toBeEnabled();
    fireEvent.click(button); expect(apply).toHaveBeenCalledOnce();
  });

  it('bloquea selección, confirmación, lectura y aplicación con disabled', async () => {
    const props = baseProps({ files: { garantia_voucher: photo() } }); mocks.scan.mockResolvedValue(scanResult());
    const view = render(<RentalGuaranteeEvidence {...props} disabled />);
    expect(screen.getByRole('button', { name: 'Cámara' })).toBeDisabled(); expect(confirmation()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Archivo · Voucher de garantía'), { target: { files: [photo()] } });
    fireEvent.click(voucherButton()); expect(mocks.scan).not.toHaveBeenCalled(); expect(props.onPick).not.toHaveBeenCalled();
    view.rerender(<RentalGuaranteeEvidence {...props} />); startVoucher();
    await screen.findByRole('button', { name: 'Aplicar datos revisados' });
    view.rerender(<RentalGuaranteeEvidence {...props} disabled />);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos revisados' })); expect(props.onApply).not.toHaveBeenCalled();
  });

  it('cancela expresamente e ignora respuestas tardías sin interferir con una lectura nueva', async () => {
    const old = deferred(); const fresh = deferred(); mocks.scan.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
    const props = baseProps({ files: { garantia_voucher: photo() } }); render(<RentalGuaranteeEvidence {...props} />); startVoucher();
    const oldSignal = mocks.scan.mock.calls[0][3]; fireEvent.click(screen.getByRole('button', { name: 'Cancelar lectura' }));
    expect(oldSignal.aborted).toBe(true); expect(props.onBusy).toHaveBeenLastCalledWith(false);
    fireEvent.click(voucherButton());
    await act(async () => { old.resolve(amountOnly(500000)); });
    expect(screen.getByRole('button', { name: 'Leyendo imagen…' })).toBeDisabled();
    expect(props.onBusy).toHaveBeenLastCalledWith(true); expect(screen.queryByText(/500.000/)).not.toBeInTheDocument();
    await act(async () => { fresh.resolve(amountOnly(100000)); });
    expect(screen.getByRole('status')).toHaveTextContent(/coincide/);
    expect(vi.mocked(props.onBusy).mock.calls.map(([busy]) => busy)).toEqual([true, false, true, false]);
  });

  it.each(['archivo', 'reserva', 'desmontaje'] as const)('aborta e ignora respuestas tardías por cambio de %s', async (change) => {
    const work = deferred(); mocks.scan.mockReturnValue(work.promise);
    const props = baseProps({ files: { garantia_voucher: photo() } });
    const view = render(<RentalGuaranteeEvidence {...props} />); startVoucher(); const signal = mocks.scan.mock.calls[0][3];
    if (change === 'archivo') view.rerender(<RentalGuaranteeEvidence {...props} files={{ garantia_voucher: photo() }} />);
    else if (change === 'reserva') view.rerender(<RentalGuaranteeEvidence {...props} detail={{ ...detail, reserva: { ...detail.reserva, id: 99 } }} />);
    else view.unmount();
    expect(signal.aborted).toBe(true); expect(props.onBusy).toHaveBeenLastCalledWith(false);
    await act(async () => { work.resolve(scanResult({ titularTarjeta: 'Respuesta obsoleta' })); });
    expect(screen.queryByText('Respuesta obsoleta')).not.toBeInTheDocument(); expect(props.onApply).not.toHaveBeenCalled();
    expect(vi.mocked(props.onBusy).mock.calls.map(([busy]) => busy)).toEqual([true, false]);
  });

  it.each(['durante', 'después'] as const)('preserva cambios concurrentes del padre hechos %s de la lectura', async (when) => {
    const work = deferred(); mocks.scan.mockReturnValue(work.promise);
    const props = baseProps({ files: { garantia_voucher: photo() } });
    const view = render(<RentalGuaranteeEvidence {...props} />); startVoucher();
    if (when === 'durante') view.rerender(<RentalGuaranteeEvidence {...props} fields={{ ...fields, bancoTarjeta: 'Edición reciente' }} />);
    await act(async () => { work.resolve(scanResult()); });
    if (when === 'después') view.rerender(<RentalGuaranteeEvidence {...props} fields={{ ...fields, bancoTarjeta: 'Edición reciente' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos revisados' }));
    expect(screen.getByText('Los datos de tarjeta cambiaron. Vuelve a leer la imagen antes de aplicar.')).toHaveAttribute('role', 'alert');
    expect(props.onApply).not.toHaveBeenCalled();
  });

  it('conserva archivos ante error y permite reintentar sin nuevas confirmaciones del mismo archivo', async () => {
    mocks.scan.mockRejectedValueOnce(new Error('synthetic-failure')).mockResolvedValueOnce(amountOnly(100000));
    const props = baseProps({ files: { garantia_voucher: photo() } }); render(<RentalGuaranteeEvidence {...props} />); startVoucher();
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo leer la imagen de la garantía.');
    expect(props.onBusy).toHaveBeenLastCalledWith(false); expect(confirmation()).toBeChecked(); expect(props.onPick).not.toHaveBeenCalled();
    fireEvent.click(voucherButton()); await screen.findByRole('status'); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Voucher de garantía' })).getByRole('img')).toBeInTheDocument();
  });
});
