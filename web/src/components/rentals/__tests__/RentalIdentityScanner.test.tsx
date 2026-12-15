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
  it('el modo automático conserva una identidad existente diferente y permite revisar el reemplazo', async () => {
    const onApply = vi.fn();
    mount(<RentalIdentityScanner disabled={false} fields={detail.campos} onApply={onApply} autoFill attachByDefault />);
    pick(); await screen.findByRole('group', { name: 'Datos detectados' });
    expect(onApply).not.toHaveBeenCalled();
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
  it('sin env informa y permite seguir manualmente; rechaza formatos y tamaños', async () => {
    vi.mocked(api.get).mockResolvedValue(response({ configured: false, maxFileSizeMb: 1 }));
    mount(<RentalIdentityScanner reservationId={14} disabled={false} fields={emptyFields()} onApply={vi.fn()} />);
    await screen.findByText(/IA no disponible/);
    fireEvent.change(screen.getByLabelText('Elegir documento de galería'), { target: { files: [new File(['x'], 'bad.pdf', { type: 'application/pdf' })] } });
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
  it('parent bloquea cierre, tabs y guardar durante lectura; conserva foto entre pestañas y pide descartar', async () => {
    let resolve!: (value: AxiosResponse) => void;
    vi.mocked(api.post).mockImplementation(() => new Promise((done) => { resolve = done; }));
    const onClose = vi.fn();
    mount(<RentalContractDialog id={14} tab="contrato" canEdit onClose={onClose} />);
    await screen.findByLabelText('Elegir documento de galería'); pick();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Leer con IA' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Leer con IA' }));
    expect(screen.getByRole('button', { name: 'Guardar como borrador' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Documentos' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' }); expect(onClose).not.toHaveBeenCalled();
    await act(async () => { resolve(response(scanned)); });
    fireEvent.click(screen.getByRole('button', { name: 'Documentos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Contrato' }));
    expect(screen.getByAltText('Vista previa del documento')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Nombre' })).toHaveValue(detail.campos.nombre);
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
  });
  it('parent oculta scanner sin permiso de edición', async () => {
    mount(<RentalContractDialog id={14} tab="contrato" canEdit={false} onClose={vi.fn()} />);
    await screen.findByLabelText('Nombre');
    expect(screen.queryByText('Leer documento con IA')).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith(expect.stringContaining('/identity/scanner'));
  });
});
