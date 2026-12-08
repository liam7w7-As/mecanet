import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fleetVehicleKeys } from '../../../hooks/useFleetVehicles';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import FleetVehicleDetail from '../FleetVehicleDetail';
import FleetVehicleFormModal from '../FleetVehicleFormModal';
import FleetVehiclesTab from '../FleetVehiclesTab';

import type { UserPublic } from '../../../stores/auth.store';
import type { FleetRentacarCategory, FleetVehicle, FleetVehicleDetail as Vehicle } from '../../../types/entities';
import type { UpdateFleetVehicleInput } from '@unithor/shared';
import type { AxiosResponse } from 'axios';
import type { ReactNode } from 'react';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

const categories: FleetRentacarCategory[] = [
  { id: 'sedan-base', nombre: 'Sedán', activo: true },
  { id: 'suv-full', nombre: 'SUV', activo: true },
  { id: 'legacy-pickup', nombre: 'Camioneta histórica', activo: false },
];
const editor: UserPublic = {
  id: 7, role: 'jefe', nombre: 'Encargado de Flota', email: 'fleet@example.test',
  permissions: [
    { modulo: 'flota', accion: 'read' },
    { modulo: 'flota', accion: 'create' },
    { modulo: 'flota', accion: 'update' },
  ],
};
const baseVehicle: Vehicle = {
  id: 3, patente: 'FLAB12', codigoInterno: 'FLT-003', marca: 'Toyota', modelo: 'Hilux', ano: 2024,
  color: null, vinChasis: null, motor: null, kilometraje: 1000, combustible: 'diesel',
  transmision: 'manual', estadoOperativo: 'disponible', sucursal: null, responsable: 'Encargado',
  categoriaRentacar: 'sedan-base', categoriaRentacarNombre: 'Sedán',
  documentSummary: { total: 0, expired: 0, expiringSoon: 0, nextExpiry: null }, documents: [],
  createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z',
};
const inactiveVehicle: Vehicle = {
  ...baseVehicle, categoriaRentacar: 'legacy-pickup', categoriaRentacarNombre: 'Camioneta histórica',
};
const catalogUrl = '/fleet-vehicles/rentacar-categories';
let client: QueryClient;
let serverVehicle: Vehicle;
let onClose: ReturnType<typeof vi.fn>;

const mount = (children: ReactNode) => render(
  <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>,
);
const renderForm = (vehicle: FleetVehicle | null = baseVehicle) =>
  mount(<FleetVehicleFormModal vehicle={vehicle} onClose={onClose} />);
const categorySelect = () => screen.getByRole('combobox', { name: 'Categoría Rent a Car' });
const readySelect = async () => {
  await waitFor(() => expect(categorySelect()).toBeEnabled());
  return categorySelect();
};
const submitForm = () => fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  serverVehicle = { ...baseVehicle };
  onClose = vi.fn();
  useAuthStore.setState({ user: editor, isAuthenticated: true, isLoading: false });
  vi.mocked(api.get).mockImplementation(async (url, config) => {
    if (url === catalogUrl) return { data: { items: categories } } as AxiosResponse;
    if (url === '/fleet-vehicles/3') return { data: { fleetVehicle: serverVehicle } } as AxiosResponse;
    if (url === '/fleet-vehicles') {
      const filter = config?.params as { categoriaRentacar?: string };
      const category = filter?.categoriaRentacar;
      const matches = !category || (category === 'sin_categoria'
        ? !serverVehicle.categoriaRentacar : serverVehicle.categoriaRentacar === category);
      return { data: { items: matches ? [serverVehicle] : [], total: matches ? 21 : 0, totalPages: matches ? 2 : 0, page: 1, pageSize: 20 } } as AxiosResponse;
    }
    throw new Error(`GET inesperado: ${url}`);
  });
  const save = async (_url: unknown, payload: unknown) => {
    const data = payload as UpdateFleetVehicleInput;
    serverVehicle = { ...serverVehicle, ...data,
      categoriaRentacarNombre: categories.find((category) => category.id === data.categoriaRentacar)?.nombre ?? null,
    };
    return { data: { fleetVehicle: serverVehicle } } as AxiosResponse;
  };
  vi.mocked(api.post).mockImplementation(save);
  vi.mocked(api.patch).mockImplementation(save);
});

afterEach(() => { cleanup(); client.clear(); });

describe('Categoría Rent a Car: formulario con hooks reales', () => {
  it.each(['create', 'update'] as const)('guarda el ID seleccionado en %s con permisos exclusivos de Flota', async (action) => {
    useAuthStore.setState({ user: { ...editor, permissions: [
      { modulo: 'flota', accion: 'read' }, { modulo: 'flota', accion: action },
    ] } });
    renderForm(action === 'create' ? null : baseVehicle);
    const select = await readySelect();
    if (action === 'create') fireEvent.change(screen.getByRole('textbox', { name: 'Patente' }), { target: { value: 'XYAB12' } });
    fireEvent.change(select, { target: { value: 'suv-full' } });
    submitForm();
    const request = action === 'create' ? api.post : api.patch;
    await waitFor(() => expect(request).toHaveBeenCalledWith(
      action === 'create' ? '/fleet-vehicles' : '/fleet-vehicles/3',
      expect.objectContaining({ categoriaRentacar: 'suv-full' }),
    ));
    expect(vi.mocked(request).mock.calls[0][1]).not.toHaveProperty('categoriaRentacarNombre');
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('borra una categoría enviando null', async () => {
    renderForm();
    fireEvent.change(await readySelect(), { target: { value: '' } });
    submitForm();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/fleet-vehicles/3', expect.objectContaining({ categoriaRentacar: null })));
  });

  it.each([null, undefined])('permite guardar un vehículo histórico con categoría %s', async (category) => {
    renderForm({ ...baseVehicle, categoriaRentacar: category, categoriaRentacarNombre: null });
    expect(await readySelect()).toHaveValue('');
    fireEvent.change(screen.getByRole('textbox', { name: 'Marca' }), { target: { value: 'Nissan' } });
    submitForm();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/fleet-vehicles/3', expect.objectContaining({ categoriaRentacar: null, marca: 'Nissan' })));
  });

  it('permite crear sin categoría', async () => {
    renderForm(null);
    await readySelect();
    fireEvent.change(screen.getByRole('textbox', { name: 'Patente' }), { target: { value: 'XYAB12' } });
    submitForm();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/fleet-vehicles', expect.objectContaining({ categoriaRentacar: null })));
  });

  it('no ofrece categorías inactivas para una nueva asignación', async () => {
    renderForm(null);
    const select = await readySelect();
    expect(within(select).queryByRole('option', { name: /Camioneta histórica/ })).not.toBeInTheDocument();
    expect(select).toHaveValue('');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('muestra y conserva la categoría actual inactiva al guardar otros campos', async () => {
    renderForm(inactiveVehicle);
    const select = await readySelect();
    expect(select).toHaveValue('legacy-pickup');
    expect(within(select).getByRole('option', { name: 'Camioneta histórica (inactiva)' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Modelo' }), { target: { value: 'Hilux renovada' } });
    submitForm();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/fleet-vehicles/3', expect.objectContaining({
      categoriaRentacar: 'legacy-pickup', modelo: 'Hilux renovada',
    })));
  });

  it.each(['', 'suv-full'])('permite salir de la categoría inactiva hacia %j sin poder reasignarla', async (value) => {
    renderForm(inactiveVehicle);
    const select = await readySelect();
    fireEvent.change(select, { target: { value } });
    expect(within(select).queryByRole('option', { name: /Camioneta histórica/ })).not.toBeInTheDocument();
    expect(select).toHaveValue(value);
    submitForm();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/fleet-vehicles/3', expect.objectContaining({ categoriaRentacar: value || null })));
  });

  it('conserva formulario y categoría si falla el catálogo inicial y permite guardar', async () => {
    let rejectCatalog!: (error: Error) => void;
    vi.mocked(api.get).mockReturnValueOnce(new Promise((_resolve, reject) => { rejectCatalog = reject; }));
    renderForm(inactiveVehicle);
    expect(categorySelect()).toHaveValue('legacy-pickup');
    expect(categorySelect()).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Marca' }), { target: { value: 'Marca editada' } });
    await act(async () => rejectCatalog(new Error('Sin conexión')));
    expect(await screen.findByText(/No se pudieron cargar las categorías/)).toBeInTheDocument();
    expect(categorySelect()).toHaveValue('legacy-pickup');
    expect(within(categorySelect()).getByRole('option', { name: 'Camioneta histórica (actual)' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Marca' })).toHaveValue('Marca editada');
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
    submitForm();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/fleet-vehicles/3', expect.objectContaining({
      categoriaRentacar: 'legacy-pickup', marca: 'Marca editada',
    })));
  });

  it('retiene una nueva selección si falla un refresco y admite reintentar sin perderla', async () => {
    renderForm();
    const select = await readySelect();
    fireEvent.change(select, { target: { value: 'suv-full' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Modelo' }), { target: { value: 'Modelo editado' } });
    vi.mocked(api.get).mockRejectedValueOnce(new Error('Catálogo no disponible'));
    await act(async () => { await client.invalidateQueries({ queryKey: fleetVehicleKeys.all }); });
    expect(await screen.findByText(/No se pudieron cargar las categorías/)).toBeInTheDocument();
    expect(select).toHaveValue('suv-full');
    expect(select).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar categorías' }));
    await readySelect();
    expect(select).toHaveValue('suv-full');
    expect(screen.getByRole('textbox', { name: 'Modelo' })).toHaveValue('Modelo editado');
    submitForm();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/fleet-vehicles/3', expect.objectContaining({
      categoriaRentacar: 'suv-full', modelo: 'Modelo editado',
    })));
  });

  it('no pierde selección ni otros campos si falla el guardado y permite reintentar', async () => {
    vi.mocked(api.patch).mockRejectedValueOnce(new Error('Sin conexión'));
    renderForm();
    const select = await readySelect();
    fireEvent.change(select, { target: { value: 'suv-full' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Color' }), { target: { value: 'Gris' } });
    submitForm();
    await screen.findByRole('alert');
    expect(select).toHaveValue('suv-full');
    expect(screen.getByRole('textbox', { name: 'Color' })).toHaveValue('Gris');
    expect(onClose).not.toHaveBeenCalled();
    submitForm();
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it.each([
    { label: 'solo lectura', permission: 'read' as const, editing: true },
    { label: 'solo creación al editar', permission: 'create' as const, editing: true },
    { label: 'solo edición al crear', permission: 'update' as const, editing: false },
  ])('respeta permisos existentes: $label', async ({ permission, editing }) => {
    useAuthStore.setState({ user: { ...editor, permissions: [{ modulo: 'flota', accion: permission }] } });
    renderForm(editing ? inactiveVehicle : null);
    expect(categorySelect()).toBeDisabled();
    expect(categorySelect()).toHaveValue(editing ? 'legacy-pickup' : '');
    fireEvent.change(categorySelect(), { target: { value: 'suv-full' } });
    submitForm();
    expect(screen.getByRole('button', { name: editing ? 'Guardar cambios' : 'Crear vehículo de flota' })).toBeDisabled();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });
});

describe('Categoría Rent a Car: listado y ficha', () => {
  it('muestra la etiqueta en la fila cerrada y permite filtrar inactivas con solo flota.read', async () => {
    useAuthStore.setState({ user: { ...editor, permissions: [{ modulo: 'flota', accion: 'read' }] } });
    mount(<FleetVehiclesTab />);
    const plate = await screen.findByText('FLAB-12');
    const summary = plate.closest('summary')!;
    expect(within(summary).getByText('Rent a Car: Sedán')).toBeInTheDocument();
    expect(summary.closest('details')).not.toHaveAttribute('open');
    expect(screen.queryByRole('button', { name: 'Editar FLAB-12' })).not.toBeInTheDocument();
    await waitFor(() => expect(within(categorySelect()).getByRole('option', { name: 'Camioneta histórica (inactiva)' })).toBeEnabled());
    expect(api.get).toHaveBeenCalledWith(catalogUrl);
    fireEvent.change(categorySelect(), { target: { value: 'legacy-pickup' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/fleet-vehicles', {
      params: expect.objectContaining({ categoriaRentacar: 'legacy-pickup', page: 1 }),
    }));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('filtra por ID o sin_categoria, reinicia la página y limpia los filtros', async () => {
    client.setQueryDefaults(fleetVehicleKeys.lists(), { staleTime: 0 });
    mount(<FleetVehiclesTab />);
    await screen.findByText('FLAB-12');
    await within(categorySelect()).findByRole('option', { name: 'SUV' });
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/fleet-vehicles', { params: expect.objectContaining({ page: 2 }) }));
    fireEvent.change(categorySelect(), { target: { value: 'suv-full' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/fleet-vehicles', { params: expect.objectContaining({ page: 1, categoriaRentacar: 'suv-full' }) }));
    fireEvent.change(categorySelect(), { target: { value: 'sin_categoria' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/fleet-vehicles', { params: expect.objectContaining({ categoriaRentacar: 'sin_categoria' }) }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Estado operativo' }), { target: { value: 'dado_de_baja' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Documentación' }), { target: { value: 'vencido' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar en flota' }), { target: { value: 'Toyota' } });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/fleet-vehicles', { params: expect.objectContaining({ search: 'Toyota' }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(categorySelect()).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Estado operativo' })).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Documentación' })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'Buscar en flota' })).toHaveValue('');
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/fleet-vehicles', { params: {
      page: 1, pageSize: 20, search: undefined, estado: undefined, vencimiento: undefined, categoriaRentacar: undefined,
    } }));
    expect(screen.getByRole('button', { name: 'Limpiar' })).toBeDisabled();
  });

  it.each([baseVehicle, { ...baseVehicle, categoriaRentacar: null, categoriaRentacarNombre: null }])(
    'muestra la categoría en la ficha de lectura sin consultar el catálogo', async (vehicle) => {
      serverVehicle = vehicle;
      useAuthStore.setState({ user: { ...editor, permissions: [{ modulo: 'flota', accion: 'read' }] } });
      mount(<FleetVehicleDetail vehicleId={3} onClose={onClose} />);
      const label = await screen.findByText('Categoría Rent a Car');
      expect(label.closest('div')).toHaveTextContent(vehicle.categoriaRentacarNombre ?? 'Sin categoría');
      expect(api.get).not.toHaveBeenCalledWith(catalogUrl);
      expect(screen.queryByRole('button', { name: 'Editar ficha' })).not.toBeInTheDocument();
    },
  );
});
