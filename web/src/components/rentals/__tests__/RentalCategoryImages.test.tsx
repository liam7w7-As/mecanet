import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { configUIRecord, configUIResponse, mountConfigUI, signInConfigUI } from './configUI-fixtures';
import { mount, quotation, quoteVehicle, signIn } from './rental-quotation-fixtures';
import { rentalCategoryImagesKey } from '../../../hooks/useRentalCategoryImages';
import { rentalConfigurationKeys } from '../../../hooks/useRentalConfiguration';
import { api } from '../../../lib/api';
import RentalConfigurationPanel from '../RentalConfigurationPanel';
import RentalQuotationForm from '../RentalQuotationForm';
import { RentalQuotationSummary } from '../RentalQuotationSummary';

import type { RentalCategoryImage, RentalCategoryImageList } from '../../../hooks/useRentalCategoryImages';
import type { RentalQuotation, UpdateRentalConfiguration } from '@unithor/shared';
import type { AxiosProgressEvent } from 'axios';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

const categoryId = configUIRecord().configuration.categorias[0].id;
const otherCategoryId = configUIRecord().configuration.categorias[1].id;
const image = (id = 'foto-1', category = categoryId): RentalCategoryImage => ({
  id, categoryId: category, nombre: `${id}.jpg`, url: `/api/rent-a-car/category-images/${id}/file`,
});
const list = (items: RentalCategoryImage[] = [], limits = {}): RentalCategoryImageList => ({ items, maxImages: 6, maxFileSizeMb: 8, ...limits });
const file = (name = 'referencia.jpg') => new File(['foto'], name, { type: 'image/jpeg' });
const input = (name = 'SEDAN') => screen.getByLabelText(`Añadir imágenes a ${name}`, { selector: 'input' });
const choose = (files: File[], name = 'SEDAN') => fireEvent.change(input(name), { target: { files } });
const metadataCalls = () => vi.mocked(api.get).mock.calls.filter(([url]) => url === '/rent-a-car/category-images');
const withSnapshot = (items?: RentalCategoryImage[]): RentalQuotation => {
  const quote = quotation();
  quote.detalle = { ...quote.detalle, categoriaRentacar: categoryId, ...(items !== undefined ? { imagenesReferenciales: items } : {}) };
  return quote;
};

describe('imágenes referenciales Rent a Car', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signInConfigUI();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:referencia') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.mocked(api.get).mockImplementation(async (url) => configUIResponse(
      url === '/rent-a-car/category-images' ? list()
        : url.endsWith('/file') ? new Blob(['foto'], { type: 'image/jpeg' })
        : url.endsWith('/vehicles') ? [] : configUIRecord(),
    ));
    vi.mocked(api.post).mockResolvedValue(configUIResponse(list([image()])));
    vi.mocked(api.delete).mockResolvedValue(configUIResponse(list()));
    vi.mocked(api.put).mockImplementation(async (_url, body) => {
      const value = body as UpdateRentalConfiguration;
      return configUIResponse({ ...configUIRecord(), revision: value.expectedRevision + 1, configuration: value.configuration });
    });
  });

  it('sube varios archivos y conserva borrador, revisión y una sola consulta de imágenes', async () => {
    const { client } = mountConfigUI(<RentalConfigurationPanel />);
    const name = await screen.findByLabelText('Nombre de la categoría 1');
    await waitFor(() => expect(input()).toBeEnabled());
    fireEvent.change(name, { target: { value: 'Sedán premium' } });
    const files = [file(), file('segunda.jpg')];
    choose(files, 'Sedán premium');
    await screen.findByRole('button', { name: 'Ampliar imagen referencial foto-1.jpg' });
    const [url, body] = vi.mocked(api.post).mock.calls[0];
    expect(url).toBe(`/rent-a-car/categories/${categoryId}/images`);
    expect((body as FormData).getAll('files')).toEqual(files);
    expect((body as FormData).get('requestId')).toMatch(/^[a-f\d-]{36}$/);
    expect(screen.getByLabelText('Nombre de la categoría 1')).toHaveValue('Sedán premium');
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeEnabled();
    expect(client.getQueryData(rentalConfigurationKeys.configuration)).toMatchObject({ revision: 7 });
    await act(async () => { await client.invalidateQueries({ queryKey: rentalCategoryImagesKey }); });
    expect(screen.getByLabelText('Nombre de la categoría 1')).toHaveValue('Sedán premium');
    expect(api.put).not.toHaveBeenCalled();
    expect(metadataCalls()).toHaveLength(2); // Initial fetch and explicit image-only invalidation.
    expect(vi.mocked(api.get).mock.calls.filter(([path]) => path === '/rent-a-car/configuration')).toHaveLength(1);
  });

  it('exige guardar categorías nuevas y habilita imágenes al recibirlas del servidor', async () => {
    mountConfigUI(<RentalConfigurationPanel />);
    await screen.findByLabelText('Nombre de la categoría 1');
    fireEvent.click(screen.getByRole('button', { name: 'Nueva categoría' }));
    fireEvent.change(screen.getByLabelText('Nombre de la categoría 9'), { target: { value: 'Eléctrico' } });
    expect(screen.getByText('Guarda la categoría para añadir imágenes.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Añadir imágenes a Eléctrico', { selector: 'input' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }));
    await waitFor(() => expect(input('Eléctrico')).toBeEnabled());
    choose([file()], 'Eléctrico');
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    const configuration = (vi.mocked(api.put).mock.calls[0][1] as UpdateRentalConfiguration).configuration;
    expect(vi.mocked(api.post).mock.calls[0][0]).toBe(`/rent-a-car/categories/${configuration.categorias[8].id}/images`);
  });

  it('muestra progreso y bloquea cierre y cambio de pestaña durante la subida', async () => {
    let finish!: (value: ReturnType<typeof configUIResponse<RentalCategoryImageList>>) => void;
    vi.mocked(api.post).mockImplementation((_url, _body, options) => {
      options?.onUploadProgress?.({ loaded: 1, total: 2 } as AxiosProgressEvent);
      return new Promise((resolve) => { finish = resolve; });
    });
    const close = vi.fn();
    mountConfigUI(<RentalConfigurationPanel onClose={close} />);
    await waitFor(() => expect(input()).toBeEnabled());
    choose([file()]);
    expect(await screen.findByText('Subiendo imágenes… 50%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '50');
    expect(screen.getByRole('button', { name: 'Cerrar' })).toBeDisabled();
    expect(screen.getByRole('tab', { name: 'Lugares' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    await act(async () => { finish(configUIResponse(list([image()]))); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cerrar' })).toBeEnabled());
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
  });

  it('reintenta el mismo lote con su UUID original', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new Error('Sin conexión'));
    mountConfigUI(<RentalConfigurationPanel />);
    await waitFor(() => expect(input()).toBeEnabled());
    choose([file(), file('otra.jpg')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar subida' }));
    await screen.findByRole('button', { name: 'Ampliar imagen referencial foto-1.jpg' });
    const bodies = vi.mocked(api.post).mock.calls.map(([, body]) => body as FormData);
    expect(bodies[0].get('requestId')).toBe(bodies[1].get('requestId'));
    expect(bodies[0].getAll('files')).toEqual(bodies[1].getAll('files'));
    expect(screen.queryByRole('button', { name: 'Reintentar subida' })).not.toBeInTheDocument();
  });

  it('valida cantidad, tamaño del servidor y formato antes de subir', async () => {
    vi.mocked(api.get).mockResolvedValueOnce(configUIResponse(configUIRecord()))
      .mockResolvedValueOnce(configUIResponse(list([], { maxImages: 1, maxFileSizeMb: 1 })));
    mountConfigUI(<RentalConfigurationPanel />);
    await waitFor(() => expect(input()).toBeEnabled());
    choose([file(), file('segunda.jpg')]);
    expect(screen.getByRole('alert')).toHaveTextContent('Máximo 1 imágenes por categoría.');
    choose([new File([new Uint8Array(1024 * 1024 + 1)], 'grande.jpg', { type: 'image/jpeg' })]);
    expect(screen.getByRole('alert')).toHaveTextContent('1 MB');
    choose([new File(['pdf'], 'archivo.pdf', { type: 'application/pdf' })]);
    expect(screen.getByRole('alert')).toHaveTextContent('JPG, PNG o WebP');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('confirma eliminación, actualiza la lista y conserva la revisión de configuración', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => configUIResponse(url === '/rent-a-car/category-images' ? list([image()])
      : url.endsWith('/file') ? new Blob(['foto']) : configUIRecord()));
    const { client } = mountConfigUI(<RentalConfigurationPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar imagen referencial foto-1.jpg' }));
    expect(api.delete).not.toHaveBeenCalled();
    const confirm = screen.getByRole('alertdialog', { name: 'Eliminar imagen referencial' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Eliminar imagen' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ampliar imagen referencial foto-1.jpg' })).not.toBeInTheDocument());
    expect(api.delete).toHaveBeenCalledWith(`/rent-a-car/categories/${categoryId}/images/foto-1`);
    expect(client.getQueryData(rentalConfigurationKeys.configuration)).toMatchObject({ revision: 7 });
    expect(screen.getByRole('button', { name: 'Guardar configuración' })).toBeDisabled();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });

  it('permite ampliar con read y oculta subidas y eliminación', async () => {
    signInConfigUI(['read']);
    vi.mocked(api.get).mockImplementation(async (url) => configUIResponse(url === '/rent-a-car/category-images' ? list([image()])
      : url.endsWith('/file') ? new Blob(['foto']) : configUIRecord()));
    mountConfigUI(<RentalConfigurationPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ampliar imagen referencial foto-1.jpg' }));
    const preview = screen.getByRole('dialog', { name: 'Imágenes referenciales' });
    expect(await within(preview).findByAltText('foto-1.jpg')).toBeInTheDocument();
    expect(screen.queryByLabelText('Añadir imágenes a SEDAN')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Eliminar imagen/ })).not.toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/rent-a-car/category-images/foto-1/file', expect.objectContaining({ responseType: 'blob', signal: expect.any(AbortSignal) }));
  });

  it('no consulta imágenes sin permiso de lectura', () => {
    signInConfigUI(['update']);
    mountConfigUI(<RentalConfigurationPanel />);
    expect(api.get).not.toHaveBeenCalled();
  });

  it.each([{ snapshot: [] }, { snapshot: [image('guardada')] }])('respeta snapshot guardado incluso vacío: $snapshot', async ({ snapshot }) => {
    mount(<RentalQuotationSummary quote={withSnapshot(snapshot)} />);
    if (snapshot.length) {
      await screen.findByAltText('guardada.jpg');
      expect(screen.getByRole('button', { name: 'Ampliar imagen referencial guardada.jpg' })).toBeInTheDocument();
    } else expect(screen.queryByRole('region', { name: 'Imágenes referenciales' })).not.toBeInTheDocument();
    expect(metadataCalls()).toHaveLength(0);
  });

  it('conserva las cotizaciones anteriores sin imágenes hasta que se editen explícitamente', () => {
    vi.mocked(api.get).mockImplementation(async (url) => configUIResponse(url.endsWith('/file') ? new Blob(['foto']) : list([image()])));
    mount(<RentalQuotationSummary quote={withSnapshot()} />);
    expect(screen.queryByRole('region', { name: 'Imágenes referenciales' })).not.toBeInTheDocument();
    expect(metadataCalls()).toHaveLength(0);
  });

  it('cambia la galería por categoría y vehículo seleccionado sin consultas por fila', async () => {
    signIn();
    const first = { ...quoteVehicle, categoriaRentacar: categoryId };
    const second = { ...quoteVehicle, id: 9, patente: 'OTRO-02', categoriaRentacar: otherCategoryId };
    vi.mocked(api.get).mockImplementation(async (url) => configUIResponse(url === '/rent-a-car/category-images'
      ? list([image('sedan'), image('hatchback', otherCategoryId)])
      : url.endsWith('/file') ? new Blob(['foto']) : url.endsWith('/vehicles') ? [first, second] : configUIRecord()));
    mount(<RentalQuotationForm vehicles={[first, second]} onClose={vi.fn()} />);
    await screen.findByRole('option', { name: 'SEDAN' });
    fireEvent.change(screen.getByLabelText('Categoría Rent a Car'), { target: { value: categoryId } });
    await screen.findByRole('button', { name: 'Ampliar imagen referencial sedan.jpg' });
    expect(screen.queryByRole('button', { name: 'Ampliar imagen referencial hatchback.jpg' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Categoría Rent a Car'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar OTRO-02 · Toyota Hilux' }));
    await screen.findByRole('button', { name: 'Ampliar imagen referencial hatchback.jpg' });
    expect(screen.queryByRole('button', { name: 'Ampliar imagen referencial sedan.jpg' })).not.toBeInTheDocument();
    expect(metadataCalls()).toHaveLength(1);
  });

  it.each([{ snapshot: [] }, { snapshot: [image('original')] }])('conserva snapshot al editar y usa categoría actual al cambiar vehículo: $snapshot', async ({ snapshot }) => {
    signIn();
    const first = { ...quoteVehicle, categoriaRentacar: categoryId };
    const second = { ...quoteVehicle, id: 9, patente: 'OTRO-02', categoriaRentacar: otherCategoryId };
    vi.mocked(api.get).mockImplementation(async (url) => configUIResponse(url === '/rent-a-car/category-images'
      ? list([image('actual'), image('otro', otherCategoryId)])
      : url.endsWith('/file') ? new Blob(['foto']) : url.endsWith('/vehicles') ? [first, second] : configUIRecord()));
    mount(<RentalQuotationForm vehicles={[first, second]} quote={withSnapshot(snapshot)} onClose={vi.fn()} />);
    await screen.findByRole('option', { name: 'SEDAN' });
    if (snapshot.length) await screen.findByAltText('original.jpg');
    expect(metadataCalls()).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Ampliar imagen referencial actual.jpg' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar OTRO-02 · Toyota Hilux' }));
    await screen.findByAltText('otro.jpg');
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar RACQ-01 · Toyota Hilux' }));
    if (snapshot.length) await screen.findByAltText('original.jpg');
    else expect(screen.queryByRole('region', { name: 'Imágenes referenciales' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ampliar imagen referencial otro.jpg' })).not.toBeInTheDocument();
    expect(metadataCalls()).toHaveLength(1);
  });

  it('no solicita archivos externos de un snapshot y permite reintentar un archivo protegido', async () => {
    const snapshot = [image('protegida'), { ...image('externa'), url: 'https://example.com/externa.webp' }];
    vi.mocked(api.get).mockRejectedValueOnce(new Error('Sin conexión')).mockResolvedValue(configUIResponse(new Blob(['foto'], { type: 'image/webp' })));
    mount(<RentalQuotationSummary quote={withSnapshot(snapshot)} />);
    await waitFor(() => expect(screen.getAllByText('Imagen no disponible')).toHaveLength(2));
    expect(api.get).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByRole('button', { name: 'Reintentar' })[0]);
    expect(await screen.findByAltText('protegida.jpg')).toBeInTheDocument();
    expect(vi.mocked(api.get).mock.calls.every(([url]) => url === '/rent-a-car/category-images/protegida/file')).toBe(true);
  });
});
