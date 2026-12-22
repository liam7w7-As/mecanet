import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mount, response } from './phase3-fixtures';
import { detail, signInDirect } from './phase5-fixtures';
import { api } from '../../../lib/api';
import RentalContractDialog from '../RentalContractDialog';
import RentalIdentityScanner from '../RentalIdentityScanner';

import type { RentalContractFields, RentalIdentityScanResult } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));
const scanned: RentalIdentityScanResult = {
  documento: 'ci', nombre: 'Nombre leído', rut: '12345678-5', domicilio: 'Calle legible 123',
  licencia: null, clase: null, vencimiento: null, advertencias: ['Revisa la lectura antes de aplicar.'],
};
const emptyFields = (): RentalContractFields => ({ ...detail.campos, nombre: '', rut: '', domicilio: '', conductor: { nombre: '', licencia: '', clase: '', vencimiento: '' } });
const image = () => new File(['image'], 'documento.jpg', { type: 'image/jpeg' });
const pick = () => fireEvent.change(screen.getByLabelText('Elegir documento de galería'), { target: { files: [image()] } });
async function read() {
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  pick();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Leer con IA' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Leer con IA' }));
  await screen.findByRole('group', { name: 'Datos detectados' });
}
describe('OCR frontend de identidad', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signInDirect();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:preview') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.mocked(api.get).mockImplementation(async (url) => response(String(url).endsWith('/identity/scanner') ? { configured: true, maxFileSizeMb: 10 } : detail));
    vi.mocked(api.post).mockResolvedValue(response(scanned));
  });
  it('envía multipart por api, timeout 45s; revisa y edita sin persistir ni aplicar automáticamente', async () => {
    const onApply = vi.fn(); const onBusyChange = vi.fn();
    mount(<RentalIdentityScanner reservationId={14} disabled={false} fields={emptyFields()} onApply={onApply} onBusyChange={onBusyChange} />);
    await read();
    expect(api.get).toHaveBeenCalledWith('/rent-a-car/reservations/14/identity/scanner');
    const [url, body, options] = vi.mocked(api.post).mock.calls[0];
    expect(url).toBe('/rent-a-car/reservations/14/identity/scan');
    expect(body).toBeInstanceOf(FormData); expect((body as FormData).get('tipo')).toBe('ci');
    expect((body as FormData).get('file')).toBeInstanceOf(File);
    expect(options).toEqual({ timeout: 45_000, signal: expect.any(AbortSignal) });
    expect(onApply).not.toHaveBeenCalled(); expect(api.put).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Nombre detectado'), { target: { value: 'Nombre corregido' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ nombre: 'Nombre corregido', conductor: expect.objectContaining({ nombre: 'Nombre leído' }) }), undefined, expect.any(Object));
    expect(onBusyChange.mock.calls).toEqual([[true], [false]]);
  });
  it('muestra comparación y exige seleccionar cada reemplazo de datos existentes', async () => {
    const onApply = vi.fn();
    mount(<RentalIdentityScanner reservationId={14} disabled={false} fields={detail.campos} onApply={onApply} />);
    await read();
    expect(screen.getByText(`Registrado: ${detail.campos.nombre}`)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('El nombre leído no coincide');
    expect(screen.getByRole('checkbox', { name: 'Reemplazar Nombre del arrendatario' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Aplicar datos seleccionados' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Reemplazar Nombre del arrendatario' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(onApply).toHaveBeenCalledWith({ ...detail.campos, nombre: 'Nombre leído' }, undefined, expect.any(Object));
  });
  it('en modo automático lee la foto y completa vacíos sin un segundo clic', async () => {
    const onApply = vi.fn();
    mount(<RentalIdentityScanner disabled={false} fields={emptyFields()} onApply={onApply} autoFill attachByDefault />);
    pick();
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ nombre: scanned.nombre, rut: scanned.rut,
      domicilio: scanned.domicilio, conductor: expect.objectContaining({ nombre: scanned.nombre }) }),
    { file: expect.any(File), tipo: 'ci' }, scanned);
    expect(api.put).not.toHaveBeenCalled();
  });
  it('cierra el resumen, permite corregir y volver a aplicar sin duplicar el adjunto', async () => {
    const onApply = vi.fn(); const dirty = vi.fn();
    function CurrentForm() {
      const [fields, setFields] = useState(emptyFields);
      return <RentalIdentityScanner disabled={false} fields={fields} autoFill attachByDefault onDirtyChange={dirty}
        onApply={(next, photo, reading) => { setFields((current) => ({ ...current, ...next })); onApply(next, photo, reading); }} />;
    }
    mount(<CurrentForm />); pick();
    const review = await screen.findByRole('button', { name: 'Revisar' });
    expect(review).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText(/4 campos aplicados/)).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Datos detectados' })).not.toBeInTheDocument();
    expect(screen.queryByAltText('Vista previa del documento')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Galería' })).not.toBeInTheDocument();
    expect(dirty).toHaveBeenLastCalledWith(false);
    fireEvent.click(review);
    expect(screen.getByLabelText('Nombre detectado')).toHaveValue(scanned.nombre);
    expect(screen.getByText(scanned.advertencias[0])).toBeVisible();
    expect(screen.getByRole('button', { name: 'Aplicar datos seleccionados' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Nombre detectado'), { target: { value: 'Nombre corregido' } });
    fireEvent.change(screen.getByLabelText('RUT / documento detectado'), { target: { value: 'TEST-001' } });
    expect(dirty).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    const corrected = expect.objectContaining({ nombre: 'Nombre corregido', rut: 'TEST-001' });
    expect(onApply).toHaveBeenLastCalledWith(corrected, undefined, corrected);
    expect(onApply).toHaveBeenCalledTimes(2);
    expect(dirty).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Revisar' })).toHaveAttribute('aria-expanded', 'false');
    expect(api.post).toHaveBeenCalledOnce();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('conserva los valores distintos sin bloquear el relleno de campos vacíos', async () => {
    const fields = { ...emptyFields(), domicilio: 'Dirección manual', rut: '12.345.678-5' };
    const onApply = vi.fn();
    mount(<RentalIdentityScanner disabled={false} fields={fields} onApply={onApply} autoFill />);
    pick();
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      nombre: scanned.nombre, domicilio: fields.domicilio, rut: fields.rut,
    }), undefined, scanned);
    expect(screen.getByText(/1 diferencia/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('Domicilio detectado'), { target: { value: 'Dirección revisada' } });
    const replace = screen.getByRole('checkbox', { name: 'Reemplazar Domicilio' });
    expect(replace).not.toBeChecked();
    fireEvent.click(replace);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({ domicilio: 'Dirección revisada', rut: fields.rut }),
      undefined, expect.objectContaining({ domicilio: 'Dirección revisada' }));
  });

  it.each([{ expectedName: 'Otro cliente' }, { expectedDocument: 'DOC-OTRO' }])(
    'bloquea el relleno si existe una discrepancia con la reserva %o y permite conservar los datos', async (expected) => {
      const onApply = vi.fn(); const dirty = vi.fn();
      mount(<RentalIdentityScanner disabled={false} fields={emptyFields()} onApply={onApply} onDirtyChange={dirty} autoFill {...expected} />);
      pick();
      expect(await screen.findByRole('alert')).toHaveTextContent('no coincide');
      expect(screen.getByText(/Reserva:/)).toBeVisible();
      expect(screen.getByRole('checkbox', { name: 'Aplicar Nombre del arrendatario' })).not.toBeChecked();
      fireEvent.click(screen.getByRole('button', { name: 'Conservar datos actuales' }));
      expect(screen.queryByLabelText('Nombre detectado')).not.toBeInTheDocument();
      expect(onApply).not.toHaveBeenCalled();
      expect(dirty).toHaveBeenLastCalledWith(false);
    });

  it('exige volver a autorizar el reemplazo si el valor cambia durante la revisión', async () => {
    const onApply = vi.fn();
    function CurrentForm() {
      const [fields, setFields] = useState(detail.campos);
      return <><button type="button" onClick={() => setFields({ ...fields, nombre: 'Nuevo valor' })}>Editar contrato</button>
        <RentalIdentityScanner disabled={false} fields={fields} onApply={onApply} autoFill /></>;
    }
    mount(<CurrentForm />); pick();
    const replace = await screen.findByRole('checkbox', { name: 'Reemplazar Nombre del arrendatario' });
    fireEvent.click(replace);
    fireEvent.click(screen.getByRole('button', { name: 'Editar contrato' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(screen.getByText(/valores actuales que cambiaron/)).toBeVisible();
    expect(replace).not.toBeChecked();
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(replace);
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ nombre: scanned.nombre }), undefined, scanned);
  });

  it('analiza el reverso una sola vez, reintenta y mantiene el destino al cambiar la foto', async () => {
    const onApply = vi.fn(); const file = image();
    vi.mocked(api.post).mockRejectedValueOnce(new Error('offline'));
    function DocumentForm() {
      const [busy, setBusy] = useState(false);
      return <RentalIdentityScanner disabled={busy} onBusyChange={setBusy} fields={emptyFields()} autoFill attachByDefault onApply={onApply}
        incomingCapture={{ tipo: 'ci', file, attachmentType: 'ci_reverso' }} />;
    }
    mount(<DocumentForm />);
    await screen.findByRole('alert');
    expect(screen.getByText('Cédula de identidad · Reverso')).toBeVisible();
    expect(api.post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('button', { name: 'Revisar' });
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ nombre: scanned.nombre }), undefined, scanned);
    expect(api.post).toHaveBeenCalledTimes(2);
    for (const [, body] of vi.mocked(api.post).mock.calls) {
      expect((body as FormData).get('tipo')).toBe('ci');
      expect((body as FormData).get('file')).toBe(file);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }));
    const replacement = new File(['replacement'], 'otra.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Capturar documento con cámara'), { target: { files: [replacement] } });
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(2));
    expect(onApply).toHaveBeenLastCalledWith(expect.any(Object), { file: replacement, tipo: 'ci', attachmentType: 'ci_reverso' }, scanned);
    expect(api.post).toHaveBeenCalledTimes(3);
  });

  it('al volver a Documentos revisa la foto de reemplazo sin repetir la lectura', async () => {
    const incoming = { tipo: 'ci', file: image(), attachmentType: 'ci_reverso' } as const;
    const scanner = <RentalIdentityScanner disabled={false} fields={emptyFields()} onApply={vi.fn()} autoFill attachByDefault
      incomingCapture={incoming} />;
    const first = mount(scanner);
    await screen.findByRole('button', { name: 'Revisar' });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }));
    const next = new File(['new'], 'reemplazo.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Elegir documento de galería'), { target: { files: [next] } });
    await screen.findByRole('button', { name: 'Revisar' });
    first.unmount();
    mount(scanner);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar' }));
    expect(screen.getByText('reemplazo.jpg')).toBeVisible();
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it('recibe la licencia de otro conductor sin copiar datos del titular al arrendatario', async () => {
    const onApply = vi.fn();
    const fields = { ...emptyFields(), nombre: 'Arrendatario de prueba', rut: 'DOC-1' };
    vi.mocked(api.post).mockResolvedValue(response({ ...scanned, documento: 'licencia', licencia: 'TEST-LIC', clase: 'B' }));
    mount(<RentalIdentityScanner disabled={false} fields={fields} onApply={onApply} autoFill attachByDefault
      expectedName={fields.nombre} expectedDocument={fields.rut}
      incomingCapture={{ tipo: 'licencia', file: image(), attachmentType: 'licencia_reverso' }} />);
    await screen.findByRole('button', { name: 'Revisar' });
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      nombre: fields.nombre, rut: fields.rut, domicilio: '', conductor: expect.objectContaining({ nombre: scanned.nombre, licencia: 'TEST-LIC' }),
    }), undefined, expect.objectContaining({ documento: 'licencia' }));
    expect((vi.mocked(api.post).mock.calls[0][1] as FormData).get('tipo')).toBe('licencia');
  });

  it('detecta la discrepancia de conductor y permite corregir una licencia adicional sin tocar al arrendatario', async () => {
    const onApply = vi.fn();
    vi.mocked(api.post).mockResolvedValue(response({ ...scanned, documento: 'licencia', licencia: 'LIC-TEST' }));
    mount(<RentalIdentityScanner disabled={false} fields={detail.campos} onApply={onApply} autoFill conductorOnly documentTypes={['licencia']}
      incomingCapture={{ tipo: 'licencia', file: image(), attachmentType: 'licencia_extra_2' }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('nombre leído no coincide');
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('RUT / documento detectado')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('N.º de licencia detectado'), { target: { value: 'LIC-REV' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(onApply).toHaveBeenCalledWith({ ...detail.campos, conductor: { ...detail.campos.conductor, licencia: 'LIC-REV' } },
      undefined, expect.objectContaining({ licencia: 'LIC-REV' }));
  });

  it('cancela una captura sustituida o retirada desde Documentos e ignora respuestas tardías', async () => {
    const finish: ((value: AxiosResponse) => void)[] = [];
    vi.mocked(api.post).mockImplementation(() => new Promise((resolve) => { finish.push(resolve); }));
    const onApply = vi.fn(); const busy = vi.fn();
    function Form() {
      const [file, setFile] = useState<File | undefined>(image);
      return <>
        <button type="button" onClick={() => setFile(image())}>Otra foto</button>
        <button type="button" onClick={() => setFile(undefined)}>Quitar foto</button>
        <RentalIdentityScanner disabled={false} fields={emptyFields()} onApply={onApply} autoFill onBusyChange={busy}
          incomingCapture={file && { tipo: 'ci', file }} />
      </>;
    }
    mount(<Form />);
    await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: 'Otra foto' }));
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.post).mock.calls[0][2]?.signal?.aborted).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Quitar foto' }));
    expect(vi.mocked(api.post).mock.calls[1][2]?.signal?.aborted).toBe(true);
    await act(async () => { finish.forEach((resolve) => resolve(response(scanned))); });
    expect(busy.mock.calls).toEqual([[true], [false], [true], [false]]);
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.queryByText('Leyendo documento…')).not.toBeInTheDocument();
  });

  it('la foto entrante inicia lectura incluso en modo de aplicación manual', async () => {
    const onApply = vi.fn(); const file = image();
    mount(<RentalIdentityScanner disabled={false} fields={emptyFields()} onApply={onApply} attachByDefault
      incomingCapture={{ tipo: 'ci', file, attachmentType: 'ci_frente' }} />);
    await screen.findByRole('group', { name: 'Datos detectados' });
    expect(onApply).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ nombre: scanned.nombre }), undefined, scanned);
  });

  it('sin IA configura el adjunto automático sin tocar los campos ni simular una lectura', async () => {
    vi.mocked(api.get).mockResolvedValue(response({ configured: false, maxFileSizeMb: 8 }));
    const onApply = vi.fn(); const dirty = vi.fn();
    mount(<RentalIdentityScanner disabled={false} fields={detail.campos} onApply={onApply} autoFill attachByDefault
      documentTypes={['licencia']} conductorOnly onDirtyChange={dirty} />);
    pick();
    await screen.findByText('Foto seleccionada');
    expect(onApply).toHaveBeenCalledOnce();
    expect(onApply).toHaveBeenCalledWith(detail.campos, { tipo: 'licencia', file: expect.any(File) });
    expect(api.post).not.toHaveBeenCalled();
    expect(dirty).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Cambiar' })).toBeEnabled();
  });

  it('si falla la configuración ofrece adjuntar explícitamente y no repite el envío', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('offline'));
    const onApply = vi.fn();
    mount(<RentalIdentityScanner disabled={false} fields={detail.campos} onApply={onApply} autoFill />);
    pick();
    const attach = await screen.findByRole('button', { name: 'Adjuntar sin leer' });
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(attach);
    expect(onApply).toHaveBeenCalledWith(detail.campos, { tipo: 'ci', file: expect.any(File) });
    expect(screen.queryByRole('button', { name: 'Adjuntar sin leer' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('si el lector está desactivado Documentos conserva su archivo sin volver a adjuntarlo', async () => {
    vi.mocked(api.get).mockResolvedValue(response({ configured: false, maxFileSizeMb: 8 }));
    const onApply = vi.fn();
    mount(<RentalIdentityScanner disabled={false} fields={detail.campos} onApply={onApply} autoFill attachByDefault
      incomingCapture={{ tipo: 'ci', file: image(), attachmentType: 'ci_reverso' }} />);
    await screen.findByText('Foto seleccionada');
    expect(api.post).not.toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('el modo automático conserva una identidad existente diferente y permite revisar el reemplazo', async () => {
    const onApply = vi.fn();
    mount(<RentalIdentityScanner disabled={false} fields={detail.campos} onApply={onApply} autoFill attachByDefault />);
    pick(); await screen.findByRole('group', { name: 'Datos detectados' });
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Aplicar datos seleccionados' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Reemplazar Nombre del arrendatario' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Reemplazar Nombre del arrendatario' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ nombre: scanned.nombre }), expect.any(Object), expect.any(Object));
  });
  it('adjunta la cédula de la misma persona aunque el formulario ya esté completo', async () => {
    const onApply = vi.fn();
    const fields = { ...emptyFields(), nombre: scanned.nombre!, rut: scanned.rut!, domicilio: scanned.domicilio!,
      conductor: { nombre: scanned.nombre!, licencia: '', clase: '', vencimiento: '' } };
    mount(<RentalIdentityScanner disabled={false} fields={fields} onApply={onApply} autoFill attachByDefault />);
    pick(); await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
    expect(onApply).toHaveBeenCalledWith(fields, { file: expect.any(File), tipo: 'ci' }, scanned);
  });
  it('no sobrescribe valores que se completaron mientras llegaba la lectura automática', async () => {
    let finish!: (value: AxiosResponse) => void;
    vi.mocked(api.post).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const onApply = vi.fn();
    function CurrentForm() {
      const [fields, setFields] = useState(emptyFields);
      return <><button type="button" onClick={() => setFields((value) => ({ ...value, nombre: 'Persona elegida durante lectura' }))}>Cambiar persona</button>
        <RentalIdentityScanner disabled={false} fields={fields} onApply={onApply} autoFill /></>;
    }
    mount(<CurrentForm />); pick();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar persona' }));
    await act(async () => { finish(response(scanned)); });
    await screen.findByRole('group', { name: 'Datos detectados' });
    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByText('Registrado: Persona elegida durante lectura')).toBeInTheDocument();
  });

  it('lee pasaporte antes de crear la reserva desde el escáner inicial', async () => {
    vi.mocked(api.post).mockResolvedValue(response({ ...scanned, documento: 'pasaporte', rut: 'AA998877' }));
    const onApply = vi.fn();
    mount(<RentalIdentityScanner disabled={false} fields={emptyFields()} onApply={onApply} attachByDefault />);
    fireEvent.change(screen.getByLabelText('Tipo de documento'), { target: { value: 'pasaporte' } });
    await read();
    expect(vi.mocked(api.post).mock.calls[0][0]).toBe('/rent-a-car/contracts/identity/scan');
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ rut: 'AA998877' }),
      expect.objectContaining({ tipo: 'pasaporte' }), expect.objectContaining({ documento: 'pasaporte' }));
  });
  it('licencia aplica solo conductor por defecto, RUT y domicilio requieren selección explícita', async () => {
    vi.mocked(api.post).mockResolvedValue(response({ ...scanned, documento: 'licencia', licencia: 'LIC-123', clase: 'B', vencimiento: '2030-12-31' }));
    const onApply = vi.fn(); const fields = { ...emptyFields(), nombre: 'Arrendatario original' };
    mount(<RentalIdentityScanner reservationId={14} disabled={false} fields={fields} onApply={onApply} />);
    fireEvent.change(screen.getByLabelText('Tipo de documento'), { target: { value: 'licencia' } });
    await read();
    expect(screen.getByRole('checkbox', { name: /Aplicar RUT del arrendatario/ })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ nombre: 'Arrendatario original', rut: '', domicilio: '', conductor: { nombre: 'Nombre leído', licencia: 'LIC-123', clase: 'B', vencimiento: '2030-12-31' } }), undefined, expect.any(Object));
  });
  it('conserva foto y revisión editable al fallar una relectura', async () => {
    mount(<RentalIdentityScanner reservationId={14} disabled={false} fields={emptyFields()} onApply={vi.fn()} />);
    await read();
    fireEvent.change(screen.getByLabelText('Nombre detectado'), { target: { value: 'Corrección conservada' } });
    vi.mocked(api.post).mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Leer con IA' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Nombre detectado')).toHaveValue('Corrección conservada');
    expect(screen.getByAltText('Vista previa del documento')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Leer con IA' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(3));
  });
  it('lee el PDF elegido para identidad, lo adjunta y contrae la revisión', async () => {
    const file = new File(['pdf'], 'documento.pdf', { type: 'application/pdf' });
    const onApply = vi.fn();
    mount(<RentalIdentityScanner disabled={false} fields={emptyFields()} autoFill attachByDefault onApply={onApply} />);
    fireEvent.change(screen.getByLabelText('Elegir documento de galería'), { target: { files: [file] } });
    await waitFor(() => expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ nombre: scanned.nombre }),
      expect.objectContaining({ tipo: 'ci', file }), expect.objectContaining({ documento: 'ci' })));
    expect(screen.getByRole('button', { name: 'Revisar' })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(screen.getByRole('link', { name: 'Ver PDF' })).toHaveAttribute('href', 'blob:preview');
    expect(screen.queryByAltText('Vista previa del documento')).not.toBeInTheDocument();
  });
  it('sin env informa y permite seguir manualmente; rechaza formatos y tamaños', async () => {
    vi.mocked(api.get).mockResolvedValue(response({ configured: false, maxFileSizeMb: 1 }));
    mount(<RentalIdentityScanner reservationId={14} disabled={false} fields={emptyFields()} onApply={vi.fn()} />);
    await screen.findByText(/IA no disponible/);
    fireEvent.change(screen.getByLabelText('Elegir documento de galería'), { target: { files: [new File(['x'], 'bad.txt', { type: 'text/plain' })] } });
    expect(screen.getByRole('alert')).toHaveTextContent('hasta 1 MB');
    fireEvent.change(screen.getByLabelText('Elegir documento de galería'), { target: { files: [new File([new Uint8Array(1024 * 1024 + 1)], 'big.png', { type: 'image/png' })] } });
    expect(screen.queryByAltText('Vista previa del documento')).not.toBeInTheDocument();
    pick(); expect(screen.getByRole('button', { name: 'Leer con IA' })).toBeDisabled();
    expect(api.post).not.toHaveBeenCalled();
  });
  it.each(['desconocido', 'licencia'] as const)('no propone datos si detectó %s al solicitar CI', async (documento) => {
    vi.mocked(api.post).mockResolvedValue(response({ ...scanned, documento }));
    mount(<RentalIdentityScanner reservationId={14} disabled={false} fields={emptyFields()} onApply={vi.fn()} />);
    await read(); expect(screen.queryByRole('button', { name: 'Aplicar datos seleccionados' })).not.toBeInTheDocument();
  });
  it('cambiar tipo invalida revisión; adjuntar captura requiere checkbox explícito', async () => {
    const onApply = vi.fn();
    mount(<RentalIdentityScanner reservationId={14} disabled={false} fields={emptyFields()} onApply={onApply} />);
    await read();
    fireEvent.click(screen.getByRole('checkbox', { name: /Adjuntar foto/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar datos seleccionados' }));
    expect(onApply).toHaveBeenCalledWith(expect.any(Object), { file: expect.any(File), tipo: 'ci' }, expect.any(Object));
    fireEvent.change(screen.getByLabelText('Tipo de documento'), { target: { value: 'licencia' } });
    expect(screen.queryByRole('group', { name: 'Datos detectados' })).not.toBeInTheDocument();
    expect(screen.getByAltText('Vista previa del documento')).toBeInTheDocument();
  });
  it('aborta al desmontar e ignora una respuesta tardía', async () => {
    let resolve!: (value: AxiosResponse) => void;
    vi.mocked(api.post).mockImplementation(() => new Promise((done) => { resolve = done; }));
    const onApply = vi.fn(); const busy = vi.fn();
    const mounted = mount(<RentalIdentityScanner reservationId={14} disabled={false} fields={emptyFields()} onApply={onApply} onBusyChange={busy} />);
    pick(); await waitFor(() => expect(screen.getByRole('button', { name: 'Leer con IA' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Leer con IA' }));
    const signal = vi.mocked(api.post).mock.calls[0][2]?.signal;
    mounted.unmount();
    await act(async () => { resolve(response(scanned)); });
    expect(signal?.aborted).toBe(true); expect(onApply).not.toHaveBeenCalled(); expect(busy).toHaveBeenLastCalledWith(false);
  });
  it('el diálogo bloquea cierre, pestañas y guardado durante la lectura automática y conserva el adjunto al navegar', async () => {
    let resolve!: (value: AxiosResponse) => void;
    vi.mocked(api.post).mockImplementation(() => new Promise((done) => { resolve = done; }));
    const onClose = vi.fn();
    mount(<RentalContractDialog id={14} tab="contrato" canEdit onClose={onClose} />);
    await screen.findByLabelText('Elegir documento de galería'); pick();
    await waitFor(() => expect(api.post).toHaveBeenCalledOnce());
    expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Documentos' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' }); expect(onClose).not.toHaveBeenCalled();
    await act(async () => { resolve(response({ ...scanned, nombre: detail.campos.nombre, rut: detail.campos.rut })); });
    expect(screen.getByRole('button', { name: 'Revisar' })).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' }));
    expect(screen.getByText('documento.jpg')).toBeVisible();
    expect(screen.getByAltText('Vista previa de la foto')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    expect(screen.getByRole('textbox', { name: 'Nombre' })).toHaveValue(detail.campos.nombre);
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
  });

  it('desde Documentos asigna la licencia adicional por su tipo de adjunto sin modificar al conductor principal', async () => {
    const extra = { ...detail.campos.conductor, nombre: 'Conductor de prueba', documentoLicencia: 'licencia_extra_3' };
    const contract = { ...detail, campos: { ...detail.campos, conductoresAdicionales: [extra] } };
    vi.mocked(api.get).mockImplementation(async (url) => response(String(url).endsWith('/identity/scanner')
      ? { configured: true, maxFileSizeMb: 8 } : contract));
    vi.mocked(api.post).mockResolvedValue(response({ ...scanned, documento: 'licencia', nombre: extra.nombre, licencia: 'TEST-EXTRA' }));
    mount(<RentalContractDialog id={14} tab="documentos" canEdit onClose={vi.fn()} />);
    const input = await screen.findByLabelText('Archivo · Licencia de conductor adicional · 3');
    fireEvent.change(input, { target: { files: [image()] } });
    await screen.findByRole('button', { name: 'Revisar' });
    expect(api.post).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    const licenses = screen.getAllByLabelText('N.º de licencia');
    expect(licenses[0]).toHaveValue('');
    expect(licenses[1]).toHaveValue('TEST-EXTRA');
    expect(screen.getByRole('textbox', { name: 'Nombre' })).toHaveValue(detail.campos.nombre);
    fireEvent.change(licenses[1], { target: { value: 'REVISADA' } });
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar' }));
    expect(screen.getByText('Registrado: REVISADA')).toBeVisible();
    expect(screen.getByLabelText('N.º de licencia detectado')).toHaveValue('TEST-EXTRA');
    expect(api.post).toHaveBeenCalledOnce();
    expect(api.put).not.toHaveBeenCalled();
  });
  it('parent oculta scanner sin permiso de edición', async () => {
    mount(<RentalContractDialog id={14} tab="contrato" canEdit={false} onClose={vi.fn()} />);
    await screen.findByLabelText('Nombre');
    expect(screen.queryByText('Leer documento con IA')).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith(expect.stringContaining('/identity/scanner'));
  });
});
