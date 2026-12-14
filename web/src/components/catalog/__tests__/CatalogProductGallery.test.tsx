import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { AxiosError } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { catalogProductImageFileUrl, useCatalogProductGalleryDraft } from '../../../hooks/useCatalogProductImages';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import CatalogItemModal from '../CatalogItemModal';
import { CatalogProductGallery, CatalogProductGalleryEditor, CatalogProductThumbnail } from '../CatalogProductGallery';

import type { CatalogProductImage, CatalogProductImageList } from '../../../hooks/useCatalogProductImages';
import type { CatalogItem } from '../../../types/entities';
import type { AxiosProgressEvent, AxiosResponse } from 'axios';
import type { ReactNode } from 'react';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));
const image = (id = 'image-1', isMain = true): CatalogProductImage => ({ id, catalogItemId: 7, nombre: `${id}.jpg`, isMain, url: `/api/catalog/7/images/${id}/file` });
const list = (items: CatalogProductImage[] = []): CatalogProductImageList => ({ items, maxImages: 6, maxFileSizeMb: 8 });
const file = (name = 'primera.jpg') => new File(['image bytes'], name, { type: 'image/jpeg' });
const response = <T,>(data: T) => ({ data }) as AxiosResponse<T>;
const product = { id: 7, division: 'ACC', tipo: 'parte', subtipo: 'en_stock', nombre: 'Filtro', codigo: 'REP-1', unidadMedida: 'unidad', precio: 0, stock: 0, stockMinimo: 0 } as CatalogItem;
function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
function Editor() {
  const gallery = useCatalogProductGalleryDraft(7);
  return <><CatalogProductGalleryEditor gallery={gallery} /><button onClick={() => void gallery.save(7).catch(() => {})}>Guardar galería</button></>;
}
function fillName() { fireEvent.change(screen.getByPlaceholderText('Ej.: Parachoque delantero'), { target: { value: 'Filtro' } }); }
const choose = (files: File[]) => fireEvent.change(screen.getByLabelText('Añadir imágenes del producto'), { target: { files } });

describe('product images and saved product retry', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useAuthStore.setState({ user: { id: 9, nombre: 'Admin', email: 'admin@test.cl', role: 'admin' }, isAuthenticated: true, isLoading: false });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:product-image') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.mocked(api.get).mockImplementation(async (url) => response(url === '/warehouses'
      ? { items: [{ id: 2, codigo: 'CENTRAL', nombre: 'Central' }, { id: 8, codigo: 'NORTE', nombre: 'Norte' }] }
      : url.endsWith('/file') ? new Blob(['photo'], { type: 'image/webp' }) : list()));
    vi.mocked(api.post).mockImplementation(async (url) => response(url === '/catalog' ? { item: product } : list([image()])));
    vi.mocked(api.patch).mockResolvedValue(response({ item: product }));
    vi.mocked(api.put).mockResolvedValue(response(list([image()])));
    vi.mocked(api.delete).mockResolvedValue(response(list()));
  });

  it('keeps the created product ID and batch UUID after a lost upload response, then retries only images', async () => {
    const onClose = vi.fn();
    let attempts = 0;
    vi.mocked(api.post).mockImplementation(async (url, _body, config) => {
      if (url === '/catalog') return response({ item: product });
      config?.onUploadProgress?.({ loaded: 5, total: 10 } as AxiosProgressEvent);
      if (++attempts === 1) throw new AxiosError('Network failure');
      return response(list([image()]));
    });
    render(<CatalogItemModal defaultDivision="ACC" onClose={onClose} />, { wrapper: wrapper() });
    fillName(); choose([file(), file('segunda.jpg')]);
    fireEvent.click(screen.getByRole('button', { name: 'Usar segunda.jpg como principal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Crear item' }));
    await screen.findByRole('button', { name: 'Reintentar imágenes' });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Producto guardado. Imágenes pendientes.')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Ej.: Parachoque delantero')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar imágenes' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    const creates = vi.mocked(api.post).mock.calls.filter(([url]) => url === '/catalog');
    const uploads = vi.mocked(api.post).mock.calls.filter(([url]) => url === '/catalog/7/images');
    expect(creates).toHaveLength(1); expect(uploads).toHaveLength(2);
    const first = uploads[0]![1] as FormData; const second = uploads[1]![1] as FormData;
    expect(first.get('requestId')).toMatch(/^[0-9a-f-]{36}$/); expect(second.get('requestId')).toBe(first.get('requestId'));
    expect(first.get('mainIndex')).toBe('1'); expect(second.getAll('files')).toEqual(first.getAll('files'));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('allows warehouse-only product creation at zero stock in the selected warehouse and blocks MEC creation', async () => {
    useAuthStore.setState({ user: { id: 9, nombre: 'Bodega', email: 'bodega@test.cl', role: 'bodeguero', permissions: [{ modulo: 'almacen', accion: 'read' }, { modulo: 'almacen', accion: 'create' }] } });
    render(<CatalogItemModal defaultDivision="ACC" defaultWarehouseId={8} onClose={vi.fn()} />, { wrapper: wrapper() });
    await waitFor(() => expect(screen.getByLabelText('Almacén del stock inicial')).toHaveValue('8'));
    expect(screen.getByRole('button', { name: 'MEC · Mecánica' })).toBeDisabled();
    fillName(); fireEvent.click(screen.getByRole('button', { name: 'Crear item' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/catalog', expect.objectContaining({ warehouseId: 8, stock: 0, division: 'ACC', tipo: 'parte' })));
  });

  it('keeps edits from being patched again when image upload fails', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new AxiosError('Network failure')).mockResolvedValue(response(list([image()])));
    const onClose = vi.fn();
    render(<CatalogItemModal item={product} onClose={onClose} />, { wrapper: wrapper() });
    await waitFor(() => expect(screen.getByLabelText('Añadir imágenes del producto')).toBeEnabled());
    choose([file()]); fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar imágenes' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(api.patch).toHaveBeenCalledOnce();
  });

  it('shows progress, chooses a main image, and removes persisted images before uploading replacements', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/file') ? new Blob(['photo']) : list([image('old')])));
    let finish: ((value: AxiosResponse<CatalogProductImageList>) => void) | undefined;
    vi.mocked(api.post).mockImplementation((_url, _body, config) => {
      config?.onUploadProgress?.({ loaded: 5, total: 10 } as AxiosProgressEvent);
      return new Promise((resolve) => { finish = resolve; });
    });
    render(<Editor />, { wrapper: wrapper() });
    await screen.findByRole('button', { name: 'Quitar old.jpg' });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar old.jpg' }));
    choose([file()]); fireEvent.click(screen.getByRole('button', { name: 'Usar primera.jpg como principal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar galería' }));
    expect(await screen.findByRole('progressbar', { name: 'Subida de imágenes' })).toHaveValue(50);
    expect(api.delete).toHaveBeenCalledWith('/catalog/7/images/old');
    expect(vi.mocked(api.delete).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(api.post).mock.invocationCallOrder[0]!);
    const body = vi.mocked(api.post).mock.calls[0]![1] as FormData;
    expect(body.get('mainIndex')).toBe('0');
    await act(async () => { finish!(response(list([image()]))); });
  });

  it('rejects too many, oversized or unsupported files without adding a draft', async () => {
    const { result } = renderHook(() => useCatalogProductGalleryDraft(null), { wrapper: wrapper() });
    act(() => result.current.add(Array.from({ length: 7 }, () => file())));
    expect(result.current.files).toHaveLength(0);
    const huge = file(); Object.defineProperty(huge, 'size', { value: 8 * 1024 * 1024 + 1 });
    act(() => result.current.add([huge])); expect(result.current.files).toHaveLength(0);
    act(() => result.current.add([new File(['svg'], 'photo.svg', { type: 'image/svg+xml' })])); expect(result.current.files).toHaveLength(0);
  });

  it('sets a persisted image as main without re-uploading files', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/file') ? new Blob(['photo']) : list([image('first'), image('second', false)])));
    render(<Editor />, { wrapper: wrapper() });
    fireEvent.click(await screen.findByRole('button', { name: 'Usar second.jpg como principal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar galería' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith('/catalog/7/images/second/main'));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('loads protected photo bytes through the session client, enlarges and releases object URLs', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/file') ? new Blob(['photo']) : list([image()])));
    const view = render(<CatalogProductGallery catalogItemId={7} />, { wrapper: wrapper() });
    fireEvent.click(await screen.findByRole('button', { name: 'Ampliar image-1.jpg' }));
    expect(screen.getByRole('dialog', { name: 'image-1.jpg' })).toBeInTheDocument();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/catalog/7/images/image-1/file', expect.objectContaining({ responseType: 'blob', signal: expect.any(AbortSignal) })));
    view.unmount(); expect(URL.revokeObjectURL).toHaveBeenCalled();
    expect(catalogProductImageFileUrl({ ...image(), url: 'https://outside.test/photo' })).toBeNull();
    expect(catalogProductImageFileUrl({ ...image(), url: '/api/catalog/8/images/image-1/file' })).toBeNull();
  });

  it('preserves ordinary product edits when gallery loading fails without changing images', async () => {
    vi.mocked(api.get).mockRejectedValue(new AxiosError('No access'));
    render(<CatalogItemModal item={product} onClose={vi.fn()} />, { wrapper: wrapper() });
    await screen.findByRole('button', { name: 'Reintentar' });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledOnce());
    expect(api.post).not.toHaveBeenCalled(); expect(api.delete).not.toHaveBeenCalled();
  });

  it('renders a compact thumbnail inside a row button without querying metadata or nesting controls', async () => {
    const metadata = { id: 'thumb', nombre: 'Miniatura', url: '/api/catalog/7/images/thumb/file' };
    const view = render(<button type="button" aria-label="Ver producto"><CatalogProductThumbnail image={metadata} /></button>);
    await screen.findByRole('img', { name: 'Miniatura' });
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledWith('/catalog/7/images/thumb/file', expect.objectContaining({ responseType: 'blob' }));
    view.rerender(<CatalogProductThumbnail />);
    expect(screen.getByLabelText('Sin imagen')).toBeInTheDocument();
  });
});
