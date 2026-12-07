import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { conflict, mount, resource, response, signIn } from './phase3-fixtures';
import { api } from '../../../lib/api';
import RentalResourceLibrary from '../RentalResourceLibrary';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

describe('Rent a Car · biblioteca fase 3', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signIn();
    vi.mocked(api.get).mockResolvedValue(response({ items: [resource], maxFileSizeMb: 1 }));
    vi.mocked(api.post).mockResolvedValue(response(resource));
    vi.mocked(api.put).mockResolvedValue(response({ ...resource, revision: 5 }));
  });

  it('sólo muestra recursos compartidos y enlaces de archivo a la API autenticada', async () => {
    vi.mocked(api.get).mockResolvedValue(response({ items: [resource, { ...resource, id: 88, categoria: 'ci_frente', nombre: 'CI privada' }, { ...resource, id: 89, categoria: 'tarjeta', nombre: 'Tarjeta privada' }], maxFileSizeMb: 1 }));
    signIn(true); mount(<RentalResourceLibrary />);
    expect(await screen.findByRole('link', { name: 'Ver Manual general' })).toHaveAttribute('href', '/api/rent-a-car/resources/3/file');
    expect(screen.queryByText('CI privada')).not.toBeInTheDocument();
    expect(screen.queryByText('Tarjeta privada')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar|Nuevo documento|Agregar ejemplos/ })).not.toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/rent-a-car/resources', expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it('exige archivo nuevo y sube metadata, actividad y envíos con FormData', async () => {
    mount(<RentalResourceLibrary />);
    await screen.findByText('Manual general');
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo documento' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Nuevo documento' }));
    fireEvent.change(dialog.getByLabelText('Nombre'), { target: { value: 'Emergencias' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Guardar documento' }));
    expect(await dialog.findByText('Selecciona un archivo.')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    const file = new File(['pdf'], 'emergencias.pdf', { type: 'application/pdf' });
    fireEvent.change(dialog.getByLabelText('Archivo'), { target: { files: [file] } });
    fireEvent.change(dialog.getByLabelText('Categoría'), { target: { value: 'emergencia' } });
    fireEvent.click(dialog.getByLabelText('Activo'));
    fireEvent.click(dialog.getByLabelText('Confirmación'));
    fireEvent.click(dialog.getByLabelText('Entrega'));
    fireEvent.click(dialog.getByRole('button', { name: 'Guardar documento' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    const [url, raw] = vi.mocked(api.post).mock.calls[0];
    expect(url).toBe('/rent-a-car/resources'); expect(raw).toBeInstanceOf(FormData);
    const body = raw as FormData;
    expect(JSON.parse(String(body.get('metadata')))).toEqual({ nombre: 'Emergencias', categoria: 'emergencia', activo: true, envios: ['confirmacion', 'entrega'] });
    expect(body.get('file')).toBe(file); expect(body.has('revision')).toBe(false);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('edita metadata y desactiva sin requerir reemplazo, enviando revisión', async () => {
    mount(<RentalResourceLibrary />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Manual general' }));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Manual actualizado' } });
    fireEvent.click(screen.getByLabelText('Activo'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar documento' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    const [url, raw] = vi.mocked(api.put).mock.calls[0];
    expect(url).toBe('/rent-a-car/resources/3');
    const body = raw as FormData;
    expect(body.get('revision')).toBe('4'); expect(body.has('file')).toBe(false);
    expect(JSON.parse(String(body.get('metadata')))).toEqual({ nombre: 'Manual actualizado', categoria: 'manual', envios: ['confirmacion'], activo: false });
  });

  it('conserva metadata y reemplazo ante 409 y falla de red, y confirma antes de recargar', async () => {
    vi.mocked(api.put).mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(conflict());
    mount(<RentalResourceLibrary />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Manual general' }));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Borrador de manual' } });
    const file = new File(['nuevo pdf'], 'nuevo.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText('Reemplazar archivo'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar documento' }));
    expect(await screen.findByText('No se pudo guardar. Tus cambios se conservan.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar documento' }));
    expect(await screen.findByText('Otra persona actualizó este documento.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Borrador de manual');
    for (const [, raw] of vi.mocked(api.put).mock.calls) expect((raw as FormData).get('file')).toBe(file);
    fireEvent.click(screen.getByRole('button', { name: 'Cargar versión actual' }));
    expect(api.get).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    expect(screen.getByLabelText('Nombre')).toHaveValue('Borrador de manual');
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Cargar versión actual' }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar y cargar' }));
    expect(await screen.findByText('No se pudo cargar la versión actual. Tu borrador se conserva.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Borrador de manual');
    vi.mocked(api.get).mockResolvedValue(response({ items: [{ ...resource, revision: 9, nombre: 'Servidor' }], maxFileSizeMb: 1 }));
    fireEvent.click(screen.getByRole('button', { name: 'Descartar y cargar' }));
    await waitFor(() => expect(screen.getByLabelText('Nombre')).toHaveValue('Servidor'));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Edición actual' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar documento' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(3));
    const body = vi.mocked(api.put).mock.calls[2][1] as FormData;
    expect(body.get('revision')).toBe('9'); expect(body.has('file')).toBe(false);
  });

  it('valida tamaño y tipo de archivos antes de enviar', async () => {
    mount(<RentalResourceLibrary />);
    await screen.findByText('Manual general');
    fireEvent.click(await screen.findByRole('button', { name: 'Nuevo documento' }));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Manual' } });
    fireEvent.change(screen.getByLabelText('Archivo'), { target: { files: [new File(['x'], 'x.html', { type: 'text/html' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar documento' }));
    expect(await screen.findByText('Selecciona PDF, JPG, PNG o WebP.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Archivo'), { target: { files: [new File([new Uint8Array(1024 * 1024 + 1)], 'big.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar documento' }));
    expect(await screen.findByText('Selecciona un archivo de hasta 1 MB que no esté vacío.')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('agrega ejemplos y refresca la lista; un error real ofrece reintento', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
    mount(<RentalResourceLibrary />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    await screen.findByText('Manual general');
    vi.mocked(api.get).mockResolvedValue(response({ items: [{ ...resource, nombre: 'Ejemplo', activo: false }], maxFileSizeMb: 1 }));
    vi.mocked(api.post).mockResolvedValue(response([{ ...resource, nombre: 'Ejemplo', activo: false }]));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar ejemplos' }));
    expect(await screen.findByText('Ejemplo')).toBeInTheDocument();
    expect(screen.getByText('Inactivo')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/resources/samples');
  });

  it('impide cerrar mientras sube y confirma antes de descartar un reemplazo', async () => {
    mount(<RentalResourceLibrary />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Manual general' }));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Edición' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' }));
    let finish!: (value: ReturnType<typeof response>) => void;
    vi.mocked(api.put).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar documento' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await act(async () => { finish(response(resource)); });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
