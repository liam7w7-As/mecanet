import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AxiosError } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { actBooking, actDetail, actNow, confirmedAct, mountAct, signInAct } from './rental-act-fixtures';
import { rentalActKey } from '../../../hooks/useRentalActs';
import { api } from '../../../lib/api';
import RentalActDialog from '../RentalActDialog';

import type { RentalActDetail, RentalActWrite } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));
vi.mock('../RentalSignaturePad', () => ({ default: ({ value, onChange, disabled }: { value: string; onChange: (value: string) => void; disabled?: boolean }) =>
  <button type="button" disabled={disabled} aria-label="Dibujar firma de prueba" data-ink={Boolean(value)}
    onClick={() => onChange(`data:image/png;base64,${'A'.repeat(120)}`)}>Firmar</button>,
}));

const response = <T,>(data: T) => ({ data }) as AxiosResponse<T>;
const photoFile = (name: string) => new File(['foto'], name, { type: 'image/jpeg' });
const conflictError = () => new AxiosError('Conflicto', '409', undefined, undefined, {
  status: 409, data: { error: { code: 'RENTAL_ACT_REVISION', message: 'Cambió el acta' } },
} as AxiosResponse);
const primary = (stage = 'entrega') => screen.getByRole('button', { name: stage === 'entrega' ? 'Confirmar entrega' : 'Confirmar devolución' });
const choose = (files: File[]) => fireEvent.change(screen.getByLabelText('Añadir fotos de galería'), { target: { files } });
const drawSignature = () => fireEvent.click(screen.getByRole('button', { name: 'Dibujar firma de prueba' }));
const submitSigned = (stage = 'entrega') => { drawSignature(); fireEvent.click(primary(stage)); };

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(actNow));
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn((file: File) => `blob:acta-${file.name}`);
    static revokeObjectURL = vi.fn();
  });
  signInAct();
  vi.mocked(api.get).mockResolvedValue(response(actDetail()));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function backend(initial = actDetail(), failureSlot?: number) {
  let server = initial;
  let fail = failureSlot;
  const uploaded: { slot: number; file: FormDataEntryValue | null; revision: string | null }[] = [];
  vi.mocked(api.get).mockImplementation(async () => response(server));
  vi.mocked(api.put).mockImplementation(async (url, body: unknown) => {
    if (body instanceof FormData) {
      const slot = Number(String(url).split('/').pop());
      expect(body.get('revision')).toBe(String(server.revision));
      uploaded.push({ slot, file: body.get('file'), revision: String(body.get('revision')) });
      if (fail === slot) { fail = undefined; throw new Error('offline'); }
      server = { ...server, firma: undefined, revision: server.revision + 1, fotos: [...server.fotos.filter((photo) => photo.slot !== slot), {
        slot, revision: (server.fotos.find((photo) => photo.slot === slot)?.revision ?? 0) + 1,
        mimeType: 'image/jpeg', sizeBytes: 4, url: '',
      }] };
    } else {
      const input = body as RentalActWrite;
      expect(input.revision).toBe(server.revision);
      server = { ...server, firma: undefined, revision: server.revision + 1, campos: input.campos, expectedPhotoSlots: input.expectedPhotoSlots };
    }
    return response(server);
  });
  vi.mocked(api.post).mockImplementation(async (url, body: unknown) => {
    if (String(url).endsWith('/signature')) {
      expect(body).toMatchObject({ revision: server.revision, nombre: expect.any(String), firma: expect.stringMatching(/^data:image\/png;base64,/) });
      server = { ...server, revision: server.revision + 1, firma: { signedAt: actNow, nombre: (body as { nombre: string }).nombre, sha256: 'a'.repeat(64) } };
      return response(server);
    }
    expect(body).toEqual({ revision: server.revision });
    expect(server.firma).toBeDefined();
    server = { ...server, estado: 'confirmada', confirmedAt: actNow, snapshot: confirmedAct(initial.stage).snapshot };
    return response({ ...actBooking(), entregadoAt: actNow });
  });
  return { uploaded, latest: () => server };
}

describe('Actas · guardado y archivos', () => {
  it.each(['entrega', 'devolucion'] as const)('guarda responsable y equipamiento por separado en %s', async (stage) => {
    const initial = { ...actDetail(stage), revision: 0 };
    const service = backend(initial);
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/act-staff')
      ? [{ id: 91, nombre: 'Operadora de arriendos' }] : service.latest()));
    const booking = { ...actBooking(), ...(stage === 'devolucion' ? { entregadoAt: '2026-12-08T12:00:00.000Z' } : {}) };
    mountAct(<RentalActDialog booking={booking} stage={stage} onClose={vi.fn()} />);
    const operator = stage === 'entrega' ? 'Entregado por' : 'Recibido por';
    const selector = await screen.findByRole('combobox', { name: operator });
    expect(selector).not.toHaveValue('');
    await screen.findByRole('option', { name: 'Operadora de arriendos' });
    fireEvent.change(selector, { target: { value: '91' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Botiquín' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'SOAT / seguro obligatorio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar preparación' }));
    await waitFor(() => expect(service.latest().campos).toMatchObject({
      responsableId: 91, [stage === 'entrega' ? 'entregadoPor' : 'recibidoPor']: 'Operadora de arriendos',
      inventario: ['botiquin', 'soat'], extras: initial.campos.extras,
    }));
  });
  it('guarda manifiesto antes de subir, conserva texto y File tras fallo y reintenta sin duplicar fotos guardadas', async () => {
    const service = backend(actDetail(), 2);
    const onConfirmed = vi.fn();
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} onConfirmed={onConfirmed} />);
    const notes = await screen.findByLabelText('Observaciones');
    const longNotes = 'Detalle de inspección. '.repeat(100).trim();
    fireEvent.change(notes, { target: { value: longNotes } });
    fireEvent.change(screen.getByLabelText('Kilometraje'), { target: { value: '12345' } });
    const files = [photoFile('uno.jpg'), photoFile('dos.jpg'), photoFile('tres.jpg')]; choose(files);
    expect(await screen.findByRole('link', { name: 'Ver foto 2 completa' })).toHaveAttribute('href', 'blob:acta-dos.jpg');
    submitSigned();
    await screen.findByRole('button', { name: 'Reintentar foto 2' });
    expect(api.post).not.toHaveBeenCalled();
    expect(notes).toHaveValue(longNotes);
    expect(screen.getByLabelText('Kilometraje')).toHaveValue(12345);
    expect(screen.getByText('tres.jpg')).toBeInTheDocument();
    const saved = vi.mocked(api.put).mock.calls[0][1] as RentalActWrite;
    expect(saved).toMatchObject({ revision: 3, expectedPhotoSlots: [1, 2, 3], campos: { observaciones: longNotes, kilometraje: 12345, fecha: null } });
    expect(service.latest().revision).toBe(5);
    submitSigned();
    await waitFor(() => expect(onConfirmed).toHaveBeenCalledTimes(1));
    expect(service.uploaded.map((item) => item.slot)).toEqual([1, 2, 2, 3]);
    expect(service.uploaded.map((item) => item.revision)).toEqual(['4', '5', '5', '6']);
    expect(service.uploaded[1].file).toBe(files[1]); expect(service.uploaded[2].file).toBe(files[1]);
    expect(vi.mocked(api.put).mock.calls.filter(([, data]) => !(data instanceof FormData))).toHaveLength(1);
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations/14/acts/entrega/confirm', { revision: 8 });
    expect(screen.queryByRole('button', { name: 'Confirmar entrega' })).not.toBeInTheDocument();
    expect(onConfirmed).toHaveBeenCalledWith(expect.objectContaining({ id: 14, entregadoAt: actNow }));
  });

  it('reintenta una foto de forma individual, persiste campos nuevos y deja las demás para el botón principal', async () => {
    const service = backend(actDetail(), 1);
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    await screen.findByLabelText('Observaciones'); choose([photoFile('uno.jpg'), photoFile('dos.jpg')]);
    submitSigned();
    const retry = await screen.findByRole('button', { name: 'Reintentar foto 1' });
    fireEvent.change(screen.getByLabelText('Recibido por'), { target: { value: 'Otra persona' } });
    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reintentar foto 1' })).not.toBeInTheDocument());
    expect(api.post).not.toHaveBeenCalled();
    expect(service.latest().campos.recibidoPor).toBe('Otra persona');
    expect(service.uploaded.map((item) => item.slot)).toEqual([1, 1]);
    expect(screen.getByText('dos.jpg')).toBeInTheDocument();
    submitSigned();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(service.uploaded.map((item) => item.slot)).toEqual([1, 1, 2]);
  });

  it('reemplaza la posición anterior y elimina por revisión del acta conservando los campos', async () => {
    const initial = actDetail(); initial.expectedPhotoSlots = [4];
    initial.fotos = [{ slot: 4, revision: 20, mimeType: 'image/png', sizeBytes: 5, url: '' }];
    const service = backend(initial);
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Observaciones'), { target: { value: 'Se conserva' } });
    const file = photoFile('reemplazo.jpg');
    fireEvent.change(screen.getByLabelText('Reemplazar foto 4'), { target: { files: [file] } });
    // A failed deletion keeps both the previous photo and the replacement File.
    vi.mocked(api.delete).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response({ ...initial, revision: 4, fotos: [], expectedPhotoSlots: [] }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar foto 4' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Quitar foto 4' })).toBeEnabled());
    expect(screen.getByText('reemplazo.jpg')).toBeInTheDocument();
    expect(screen.getByLabelText('Observaciones')).toHaveValue('Se conserva');
    submitSigned();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(service.uploaded).toHaveLength(1); expect(service.uploaded[0]).toMatchObject({ slot: 4, revision: '4' });
    expect(service.latest().fotos).toHaveLength(1); expect(service.latest().fotos[0].revision).toBe(21);
    expect(api.delete).toHaveBeenCalledWith('/rent-a-car/reservations/14/acts/entrega/photos/4', { data: { revision: 3 } });
  });

  it('elimina una foto remota correctamente sin guardar ni perder el borrador', async () => {
    const initial = actDetail(); initial.expectedPhotoSlots = [1]; initial.fotos = confirmedAct().fotos;
    vi.mocked(api.get).mockResolvedValue(response(initial));
    vi.mocked(api.delete).mockResolvedValue(response({ ...initial, revision: 4, fotos: [], expectedPhotoSlots: [] }));
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Observaciones'), { target: { value: 'Borrador local' } });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar foto 1' }));
    await waitFor(() => expect(screen.queryByRole('figure', { name: 'Foto 1' })).not.toBeInTheDocument());
    expect(screen.getByLabelText('Observaciones')).toHaveValue('Borrador local');
    expect(api.put).not.toHaveBeenCalled(); expect(api.post).not.toHaveBeenCalled();
  });

  it('valida formato/tamaño, limita nueve, ofrece cámara separada y libera previews al desmontar', async () => {
    const { unmount } = mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    await screen.findByLabelText('Observaciones');
    expect(screen.getByLabelText('Añadir fotos de galería')).toHaveAttribute('multiple');
    expect(screen.getByLabelText('Tomar foto')).toHaveAttribute('capture', 'environment');
    expect(screen.getByLabelText('Tomar foto')).not.toHaveAttribute('multiple');
    choose([new File(['bad'], 'bad.gif', { type: 'image/gif' })]);
    expect(screen.getByText('Elige fotos JPG, PNG o WebP.')).toBeInTheDocument();
    const huge = photoFile('grande.jpg'); Object.defineProperty(huge, 'size', { value: 8 * 1024 * 1024 + 1 });
    choose([huge]); expect(screen.getByText(/Cada foto debe pesar/)).toBeInTheDocument();
    choose([new File([], 'vacia.png', { type: 'image/png' })]); expect(screen.getByText(/Cada foto debe pesar/)).toBeInTheDocument();
    choose(Array.from({ length: 10 }, (_, index) => photoFile(`${index}.jpg`)));
    expect(screen.getByText('Puedes adjuntar hasta 9 fotos.')).toBeInTheDocument();
    expect(screen.getAllByRole('figure')).toHaveLength(9);
    expect(screen.getByLabelText('Añadir fotos de galería')).toBeDisabled();
    expect(screen.getByLabelText('Reemplazar foto 1')).toBeEnabled();
    const revoke = URL.revokeObjectURL;
    unmount(); expect(revoke).toHaveBeenCalledTimes(9);
  });

  it('exige completar o quitar una posición planificada sin inventar fotos obligatorias', async () => {
    const detail = actDetail(); detail.expectedPhotoSlots = [3]; backend(detail);
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    await screen.findByLabelText('Observaciones'); submitSigned();
    await screen.findByText('Adjunta las fotos pendientes o quítalas antes de confirmar.');
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar foto 3' })); submitSigned();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls.at(-1)?.[1]).toMatchObject({ expectedPhotoSlots: [] });
  });
});

describe('Actas · conflictos y protección de borradores', () => {
  it('no reinicia campos ni File al refetchear y requiere revisar campos ajenos antes de aplicar revisión', async () => {
    const initial = actDetail(); initial.campos.fecha = '2026-12-07T02:59:00Z';
    const remote = { ...initial, revision: 8, campos: { ...initial.campos, fecha: '2026-12-07T03:00:00Z', combustible: '1/2', recibidoPor: 'Otra persona' } };
    vi.mocked(api.get).mockResolvedValue(response(initial));
    vi.mocked(api.put).mockRejectedValueOnce(conflictError());
    const { client } = mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    const notes = await screen.findByLabelText('Observaciones');
    fireEvent.change(notes, { target: { value: 'Mi inspección' } }); choose([photoFile('pendiente.jpg')]);
    submitSigned(); await screen.findByRole('button', { name: 'Actualizar versión' });
    expect(primary()).toBeDisabled();
    expect(vi.mocked(api.get).mock.calls.filter(([url]) => url.endsWith('/acts/entrega'))).toHaveLength(1);
    vi.mocked(api.get).mockResolvedValue(response(remote));
    await act(async () => { await client.invalidateQueries({ queryKey: rentalActKey(14, 'entrega') }); });
    expect(screen.getByLabelText('Observaciones')).toBe(notes); expect(notes).toHaveValue('Mi inspección');
    expect(screen.getByLabelText('Combustible')).toHaveValue('Lleno'); expect(screen.getByText('pendiente.jpg')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar versión' }));
    const apply = await screen.findByRole('button', { name: 'Aplicar revisión' }); expect(apply).toBeDisabled();
    expect(primary()).toBeDisabled();
    const review = within(screen.getByRole('region', { name: 'Revisar versión actual' }));
    expect(review.getByText('06-12-26, 23:59')).toBeInTheDocument();
    expect(review.getByText('07-12-26, 00:00')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Resolver fecha y hora'), { target: { value: 'server' } });
    fireEvent.change(screen.getByLabelText('Resolver combustible'), { target: { value: 'server' } });
    fireEvent.change(screen.getByLabelText('Resolver recibido por'), { target: { value: 'draft' } });
    fireEvent.click(apply);
    expect(screen.getByLabelText('Combustible')).toHaveValue('1/2'); expect(screen.getByLabelText('Recibido por')).toHaveValue('Cliente');
    expect(notes).toHaveValue('Mi inspección'); expect(screen.getByText('pendiente.jpg')).toBeInTheDocument();
    const service = backend(remote);
    submitSigned();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(service.latest().campos).toMatchObject({ fecha: remote.campos.fecha, combustible: '1/2', recibidoPor: 'Cliente', observaciones: 'Mi inspección' });
    expect(vi.mocked(api.put).mock.calls[1][1]).toMatchObject({ revision: 8, expectedPhotoSlots: [1] });
  });

  it('protege cierre dirty, bloquea cierre pendiente y permite reintentar carga', async () => {
    const onClose = vi.fn();
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response(actDetail()));
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={onClose} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar carga del acta' }));
    fireEvent.change(await screen.findByLabelText('Observaciones'), { target: { value: 'Cambios' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).not.toHaveBeenCalled(); expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    let finish!: (value: AxiosResponse<RentalActDetail>) => void;
    vi.mocked(api.put).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    vi.mocked(api.post).mockRejectedValueOnce(new Error('offline'));
    submitSigned();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' }); expect(onClose).not.toHaveBeenCalled();
    await act(async () => { finish(response({ ...actDetail(), revision: 4 })); });
    await waitFor(() => expect(primary()).toBeEnabled());
    expect(screen.getByLabelText('Observaciones')).toHaveValue('Cambios');
  });

  it('vuelve a guardar el borrador elegido sobre una nueva base aunque coincida con el último guardado', async () => {
    const initial = actDetail(); initial.campos.fecha = actNow;
    const remote = { ...initial, revision: 8, campos: { ...initial.campos, combustible: 'Vacío' } };
    vi.mocked(api.get).mockResolvedValue(response(initial));
    const { client } = mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    await screen.findByLabelText('Combustible');
    vi.mocked(api.get).mockResolvedValue(response(remote));
    await act(async () => { await client.invalidateQueries({ queryKey: rentalActKey(14, 'entrega') }); });
    fireEvent.click(await screen.findByRole('button', { name: 'Actualizar versión' }));
    fireEvent.change(await screen.findByLabelText('Resolver combustible'), { target: { value: 'draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar revisión' }));
    const service = backend(remote);
    submitSigned(); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ revision: 8, campos: { combustible: 'Lleno' } });
    expect(service.latest().campos.combustible).toBe('Lleno');
  });
});

describe('Actas · preparación y firma obligatoria', () => {
  it('permite guardar campos y fotos antes del horario, sin depósito ni firma, y no confirma', async () => {
    const booking = { ...actBooking(), estado: 'pendiente' as const, depositoConfirmadoAt: null, retiroAt: '2026-12-09T15:00:00.000Z' };
    const initial = actDetail(); initial.revision = 0;
    const service = backend(initial);
    mountAct(<RentalActDialog booking={booking} stage="entrega" onClose={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Observaciones'), { target: { value: 'Preparación sin depósito' } });
    choose([photoFile('preparada.jpg')]);
    expect(primary()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar preparación' }));
    await waitFor(() => expect(service.uploaded).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar preparación' })).toBeEnabled());
    expect(service.latest().campos.observaciones).toBe('Preparación sin depósito');
    expect(service.latest().fotos).toHaveLength(1); expect(api.post).not.toHaveBeenCalled();
    drawSignature(); fireEvent.click(screen.getByRole('button', { name: 'Guardar firma' }));
    await screen.findByRole('img', { name: 'Firma guardada del cliente' });
    expect(api.post).toHaveBeenCalledTimes(1); expect(vi.mocked(api.post).mock.calls[0][0]).toMatch(/\/signature$/);
    expect(service.latest().estado).toBe('pendiente'); expect(primary()).toBeDisabled();
  });

  it('guarda el borrador pero exige firma explícita y usa la nueva revisión al confirmar', async () => {
    const service = backend();
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    await screen.findByLabelText('Observaciones');
    fireEvent.click(primary());
    await screen.findByText('El cliente debe dibujar su firma antes de confirmar el acta.');
    expect(api.post).not.toHaveBeenCalled();
    submitSigned();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.post).mock.calls.map(([url, body]) => [url, (body as { revision: number }).revision])).toEqual([
      ['/rent-a-car/reservations/14/acts/entrega/signature', 3], ['/rent-a-car/reservations/14/acts/entrega/confirm', 4],
    ]);
    expect(service.latest().estado).toBe('confirmada');
  });

  it('admite confirmar una entrega sin depósito cuando llega la hora, dejando contrato y garantía al servidor', async () => {
    const booking = { ...actBooking(), estado: 'pendiente' as const, depositoConfirmadoAt: null };
    backend();
    mountAct(<RentalActDialog booking={booking} stage="entrega" onClose={vi.fn()} />);
    await screen.findByLabelText('Observaciones');
    expect(primary()).toBeEnabled();
    submitSigned();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.post).mock.calls[1][0]).toMatch(/\/confirm$/);
  });

  it('reutiliza una firma guardada al confirmar y exige volver a firmar cuando se edita el acta', async () => {
    const initial = actDetail(); initial.firma = { signedAt: actNow, nombre: actBooking().detalle.nombre, sha256: 'a'.repeat(64) };
    const service = backend(initial);
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    await screen.findByRole('img', { name: 'Firma guardada del cliente' });
    fireEvent.change(screen.getByLabelText('Observaciones'), { target: { value: 'Revisión nueva' } });
    expect(screen.queryByRole('img', { name: 'Firma guardada del cliente' })).not.toBeInTheDocument();
    fireEvent.click(primary());
    await screen.findByText('El cliente debe dibujar su firma antes de confirmar el acta.');
    expect(service.latest().firma).toBeUndefined(); expect(api.post).not.toHaveBeenCalled();
    submitSigned();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(service.latest().campos.observaciones).toBe('Revisión nueva');
  });

  it('confirma directamente con firma ya guardada sin sustituirla por una imagen nueva', async () => {
    const initial = actDetail(); initial.firma = { signedAt: actNow, nombre: actBooking().detalle.nombre, sha256: 'a'.repeat(64) };
    backend(initial);
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    await screen.findByRole('img', { name: 'Firma guardada del cliente' });
    fireEvent.click(primary());
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/reservations/14/acts/entrega/confirm', { revision: 3 });
    expect(api.put).not.toHaveBeenCalled();
  });

  it('prepara devolución solo tras entregar; guarda fecha futura y firma sin confirmar hasta la llegada', async () => {
    const initial = actDetail('devolucion'); initial.campos.fecha = '2026-12-09T14:00:00.000Z';
    const service = backend(initial);
    const booking = { ...actBooking(), entregadoAt: '2026-12-06T12:00:00.000Z' };
    mountAct(<RentalActDialog booking={booking} stage="devolucion" onClose={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Observaciones'), { target: { value: 'Lista para recibir' } });
    expect(primary('devolucion')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar preparación' }));
    await waitFor(() => expect(service.latest().revision).toBe(4));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar preparación' })).toBeEnabled());
    drawSignature(); fireEvent.click(screen.getByRole('button', { name: 'Guardar firma' }));
    await screen.findByRole('img', { name: 'Firma guardada del cliente' });
    expect(api.post).toHaveBeenCalledTimes(1); expect(service.latest().estado).toBe('pendiente');
    expect(primary('devolucion')).toBeDisabled();
  });

  it('no ofrece preparación de devolución antes de entregar', async () => {
    backend(actDetail('devolucion'));
    mountAct(<RentalActDialog booking={actBooking()} stage="devolucion" onClose={vi.fn()} />);
    await screen.findByLabelText('Firma del acta');
    expect(screen.queryByRole('button', { name: 'Guardar preparación' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Dibujar firma de prueba' })).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled(); expect(api.post).not.toHaveBeenCalled();
  });
});

describe('Actas · permisos e inmutabilidad', () => {
  it.each([false, true])('solo lectura sin controles de archivos ni escrituras (readonly explícito: %s)', async (explicit) => {
    signInAct(explicit ? ['read', 'update', 'export'] : ['read']);
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} readonly={explicit} />);
    await screen.findByText('Silla original × 2 · Entregado');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument(); expect(screen.queryByLabelText('Añadir fotos de galería')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar entrega' })).not.toBeInTheDocument(); expect(screen.queryByRole('link', { name: 'Imprimir PDF' })).not.toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled(); expect(api.post).not.toHaveBeenCalled();
  });

  it('sin read no consulta ni muestra datos aunque tenga update/export', () => {
    signInAct(['update', 'export']); mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('No tienes permiso para leer actas.'); expect(api.get).not.toHaveBeenCalled();
  });

  it.each([true, false])('confirmada muestra snapshot inmutable y PDF solo con export (%s)', async (exportAllowed) => {
    signInAct(exportAllowed ? ['read', 'update', 'export'] : ['read', 'update']);
    vi.mocked(api.get).mockResolvedValue(response(confirmedAct('devolucion')));
    const changed = actBooking(); changed.detalle.nombre = 'Nombre nuevo'; changed.detalle.precioDiario = 99000;
    mountAct(<RentalActDialog booking={changed} stage="devolucion" onClose={vi.fn()} />);
    await screen.findByText(/Cliente histórico/); expect(screen.queryByText(/Nombre nuevo/)).not.toBeInTheDocument();
    expect(screen.getByText('Registro inmutable')).toBeInTheDocument(); expect(screen.getByText('$40.000')).toBeInTheDocument();
    expect(screen.getByText('$20.000')).toBeInTheDocument(); expect(screen.getByText('$60.000')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument(); expect(screen.queryByLabelText('Tomar foto')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar devolución' })).not.toBeInTheDocument();
    const pdf = screen.queryByRole('link', { name: 'Imprimir PDF' });
    if (exportAllowed) { expect(pdf).toHaveAttribute('href', '/api/rent-a-car/reservations/14/acts/devolucion/pdf'); expect(pdf).toHaveAttribute('target', '_blank'); }
    else expect(pdf).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Foto 1' })).toHaveAttribute('src', '/api/rent-a-car/reservations/14/acts/devolucion/photos/1?revision=2');
    expect(api.put).not.toHaveBeenCalled(); expect(api.post).not.toHaveBeenCalled();
  });

  it('confirmada desde otro operador bloquea inmediatamente el formulario existente', async () => {
    const { client } = mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Observaciones'), { target: { value: 'Mi borrador' } });
    act(() => { client.setQueryData(rentalActKey(14, 'entrega'), confirmedAct()); });
    expect(await screen.findByText('Registro inmutable')).toBeInTheDocument(); expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar entrega' })).not.toBeInTheDocument();
  });

  it('una entrega legacy ya registrada no se confirma nuevamente aunque el acta sea pendiente', async () => {
    const booking = { ...actBooking(), entregadoAt: '2026-12-06T12:00:00.000Z' };
    mountAct(<RentalActDialog booking={booking} stage="entrega" onClose={vi.fn()} />);
    await screen.findByText(/El acta histórica aún no está confirmada/);
    expect(screen.getByText('Entrega registrada · 06-12-26, 09:00')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar entrega' })).not.toBeInTheDocument(); expect(api.post).not.toHaveBeenCalled();
  });

  it('una devolución legacy pendiente conserva la fecha real histórica al mostrarla', async () => {
    const booking = { ...actBooking(), estado: 'devuelto' as const, entregadoAt: '2026-12-06T12:00:00.000Z', devueltoAt: '2026-12-06T16:00:00.000Z' };
    const detail = actDetail('devolucion'); detail.revision = 0; detail.campos.fecha = booking.devueltoAt;
    vi.mocked(api.get).mockResolvedValue(response(detail));
    mountAct(<RentalActDialog booking={booking} stage="devolucion" onClose={vi.fn()} />);
    await screen.findByText(/El acta histórica aún no está confirmada/);
    expect(screen.getByText('06-12-26, 13:00')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar devolución' })).not.toBeInTheDocument();
  });
});

describe('Actas · devolución y extras', () => {
  it.each([[3600000, '$0', null], [3600001, '$25.000', '12 h'], [10800000, '$25.000', '12 h'], [10800001, '$50.000', '24 h']] as const)(
    'calcula atraso %s ms con tarifa histórica, preservando segundos sin tocar fecha', async (delay, price, hours) => {
      const booking = { ...actBooking(), entregadoAt: '2026-12-06T12:00:00.000Z', devolucionAt: new Date(Date.parse(actNow) - delay).toISOString() };
      vi.mocked(api.get).mockResolvedValue(response(actDetail('devolucion')));
      mountAct(<RentalActDialog booking={booking} stage="devolucion" onClose={vi.fn()} />);
      const calculation = await screen.findByLabelText('Cálculo de devolución');
      const chargeRow = within(calculation).getByText(hours ? `Recargo por atraso · ${hours}` : 'Recargo por atraso').parentElement;
      expect(chargeRow).toHaveTextContent(price);
      backend(actDetail('devolucion'));
      submitSigned('devolucion');
      await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
      expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ campos: { fecha: actNow } });
    },
  );

  it('devolución nueva ignora fecha pactada futura y admite retorno anticipado en el momento', async () => {
    const booking = { ...actBooking(), entregadoAt: actNow, devolucionAt: '2026-12-09T15:00:00.000Z' };
    const initial = actDetail('devolucion'); initial.revision = 0; initial.campos.fecha = booking.devolucionAt;
    backend(initial);
    mountAct(<RentalActDialog booking={booking} stage="devolucion" onClose={vi.fn()} />);
    expect(await screen.findByLabelText('Fecha de devolución real')).toHaveValue('2026-12-07');
    expect(screen.getByLabelText('Hora de devolución real')).toHaveValue('12');
    expect(screen.getByLabelText('Minutos de devolución real')).toHaveValue('00');
    expect(primary('devolucion')).toBeEnabled(); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    submitSigned('devolucion'); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ revision: 0, campos: { fecha: actNow } });
  });

  it('conserva fecha guardada con segundos; al tocarla interpreta hora Chile y valida futuro/entrega', async () => {
    const booking = { ...actBooking(), entregadoAt: '2026-12-07T13:00:00.000Z' };
    const initial = actDetail('devolucion'); initial.campos.fecha = '2026-12-07T14:00:37.000Z'; backend(initial);
    mountAct(<RentalActDialog booking={booking} stage="devolucion" onClose={vi.fn()} />);
    const hour = await screen.findByLabelText('Hora de devolución real');
    expect(hour).toHaveValue('11');
    fireEvent.change(hour, { target: { value: '13' } });
    expect(screen.getByRole('alert')).toHaveTextContent('no puede estar en el futuro'); expect(primary('devolucion')).toBeDisabled();
    fireEvent.change(hour, { target: { value: '09' } });
    expect(screen.getByRole('alert')).toHaveTextContent('posterior a la entrega');
    fireEvent.change(hour, { target: { value: '11' } });
    submitSigned('devolucion'); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ campos: { fecha: '2026-12-07T14:00:00.000Z' } });
  });

  it('mantiene exactamente los segundos de una fecha guardada sin tocarla', async () => {
    const booking = { ...actBooking(), entregadoAt: '2026-12-07T13:00:00.000Z' };
    const initial = actDetail('devolucion'); initial.campos.fecha = '2026-12-07T14:00:37.000Z';
    const service = backend(initial);
    mountAct(<RentalActDialog booking={booking} stage="devolucion" onClose={vi.fn()} />);
    await screen.findByLabelText('Hora de devolución real');
    fireEvent.change(screen.getByLabelText('Observaciones'), { target: { value: 'Fecha intacta' } });
    submitSigned('devolucion'); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(service.latest().campos.fecha).toBe('2026-12-07T14:00:37.000Z');
  });

  it('extras de devolución fijan nombre/cantidad, admiten faltante/observado y guardan notas completas sin cargos extra', async () => {
    const booking = { ...actBooking(), entregadoAt: '2026-12-06T12:00:00.000Z' }; const service = backend(actDetail('devolucion'));
    mountAct(<RentalActDialog booking={booking} stage="devolucion" onClose={vi.fn()} />);
    expect(await screen.findByLabelText('Extra 1')).toHaveAttribute('readonly'); expect(screen.getByLabelText('Cantidad de extra 1')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Añadir extra' })).not.toBeInTheDocument(); expect(screen.queryByRole('button', { name: 'Quitar extra 1' })).not.toBeInTheDocument();
    expect(within(screen.getByLabelText('Estado de extra 1')).getAllByRole('option').map((option) => option.getAttribute('value')))
      .toEqual(['devuelto', 'faltante', 'observado']);
    fireEvent.change(screen.getByLabelText('Estado de extra 1'), { target: { value: 'observado' } });
    fireEvent.change(screen.getByLabelText('Estado de extra 1'), { target: { value: 'faltante' } });
    fireEvent.change(screen.getByLabelText('Notas de extra 1'), { target: { value: 'Falta una silla' } });
    const notes = 'n'.repeat(3500); expect(screen.getByLabelText('Observaciones')).toHaveAttribute('maxlength', '4000');
    fireEvent.change(screen.getByLabelText('Observaciones'), { target: { value: notes } });
    submitSigned('devolucion'); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(service.latest().campos.observaciones).toBe(notes);
    expect(service.latest().campos.extras).toEqual([{ id: 'silla', nombre: 'Silla original', cantidad: 2, estado: 'faltante', notas: 'Falta una silla' }]);
    expect(vi.mocked(api.post).mock.calls).toEqual([
      ['/rent-a-car/reservations/14/acts/devolucion/signature', expect.objectContaining({ revision: expect.any(Number), firma: expect.any(String) })],
      ['/rent-a-car/reservations/14/acts/devolucion/confirm', expect.objectContaining({ revision: expect.any(Number) })],
    ]);
  });

  it('entrega permite extras manuales con UUID seguro y quitarlos antes de guardar', async () => {
    backend(); mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Añadir extra' }));
    fireEvent.change(screen.getByLabelText('Extra 2'), { target: { value: 'Cable USB' } });
    fireEvent.change(screen.getByLabelText('Cantidad de extra 2'), { target: { value: '3' } });
    expect(within(screen.getByLabelText('Estado de extra 2')).getAllByRole('option').map((option) => option.getAttribute('value')))
      .toEqual(['entregado', 'observado']);
    fireEvent.click(screen.getByRole('button', { name: 'Quitar extra 1' }));
    expect(screen.getByLabelText('Extra 1')).toHaveValue('Cable USB');
    expect(screen.queryByLabelText('Hora de devolución real')).not.toBeInTheDocument();
    submitSigned(); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    const input = vi.mocked(api.put).mock.calls[0][1] as RentalActWrite;
    expect(input.campos.extras).toEqual([{ id: expect.stringMatching(/^[a-f0-9-]{36}$/), nombre: 'Cable USB', cantidad: 3, estado: 'entregado', notas: '' }]);
  });

  it('conserva la fecha de preparación al guardar y firmar la entrega, aunque sea futura', async () => {
    const initial = actDetail(); initial.revision = 0; initial.campos.fecha = '2026-12-08T15:00:00.000Z'; backend(initial);
    mountAct(<RentalActDialog booking={actBooking()} stage="entrega" onClose={vi.fn()} />);
    await screen.findByLabelText('Observaciones'); submitSigned();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls[0][1]).toMatchObject({ revision: 0, campos: { fecha: initial.campos.fecha } });
  });
});
