import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import FleetVehiclesTab from '../FleetVehiclesTab';

import type { UserPublic } from '../../../stores/auth.store';
import type { FleetVehicle, PaginatedResponse } from '../../../types/entities';
import type { UpdateFleetVehicleInput } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() },
  getCookie: vi.fn(),
  setSessionExpiredHandler: vi.fn(),
}));

const vehicle: FleetVehicle = {
  id: 3,
  patente: 'FLAB12',
  codigoInterno: 'FLT-003',
  marca: 'Toyota',
  modelo: 'Hilux',
  ano: 2024,
  color: 'Blanco',
  vinChasis: 'VIN-PRIVATE-UNCHANGED',
  motor: null,
  kilometraje: 18400,
  combustible: 'diesel',
  transmision: 'manual',
  estadoOperativo: 'disponible',
  sucursal: 'Casa matriz',
  responsable: 'María Soto',
  propietario: 'Propietario privado',
  motivoBaja: null,
  createdAt: '2026-09-01T10:00:00.000Z',
  updatedAt: '2026-10-20T10:00:00.000Z',
  documentSummary: { total: 0, expired: 0, expiringSoon: 0, nextExpiry: null },
};

const editor: UserPublic = {
  id: 7,
  nombre: 'Responsable flota',
  email: 'flota@unithor.local',
  role: 'jefe',
  permissions: [{ modulo: 'flota', accion: 'read' }, { modulo: 'flota', accion: 'update' }],
};

const paginated = (items: FleetVehicle[]): PaginatedResponse<FleetVehicle> => ({
  items, total: items.length, page: 1, pageSize: 20, totalPages: items.length ? 1 : 0,
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
};

let queryClient: QueryClient;
let serverVehicles: FleetVehicle[];

const renderFleet = () => render(
  <QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={['/vehicles?tab=flota']}>
      <FleetVehiclesTab />
    </MemoryRouter>
  </QueryClientProvider>,
);

const findRowSelect = () =>
  screen.findByRole('combobox', { name: 'Estado operativo de FLAB-12' });

describe('Flota inline status select (real fleet hooks, mocked HTTP API)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } },
    });
    serverVehicles = [{ ...vehicle }];
    useAuthStore.setState({ user: editor, isAuthenticated: true, isLoading: false });
    vi.mocked(api.get).mockImplementation((url, config) => {
      if (url === '/fleet-vehicles/rentacar-categories') return Promise.resolve({ data: { items: [] } } as AxiosResponse);
      if (url !== '/fleet-vehicles') return Promise.reject(new Error(`Unexpected GET: ${url}`));
      const { estado } = (config?.params ?? {}) as { estado?: FleetVehicle['estadoOperativo'] };
      return Promise.resolve({
        data: paginated(serverVehicles.filter((item) => !estado || item.estadoOperativo === estado)),
      } as AxiosResponse);
    });
    vi.mocked(api.patch).mockImplementation(async (_url, payload) => {
      const data = payload as UpdateFleetVehicleInput;
      serverVehicles = serverVehicles.map((item) => item.id === 3 ? { ...item, ...data } : item);
      return { data: { fleetVehicle: { ...serverVehicles[0], documents: [] } } } as AxiosResponse;
    });
  });

  afterEach(() => {
    cleanup();
    queryClient.clear();
  });

  it.each([
    { label: 'admin', user: { ...editor, role: 'admin' as const, permissions: [] }, allowed: true },
    { label: 'desarrollador', user: { ...editor, role: 'desarrollador' as const, permissions: [] }, allowed: true },
    { label: 'explicit flota.update', user: editor, allowed: true },
    { label: 'default read-only jefe', user: { ...editor, permissions: undefined }, allowed: false },
    { label: 'only taller.update', user: { ...editor, permissions: [{ modulo: 'taller' as const, accion: 'update' as const }] }, allowed: false },
  ])('uses existing flota.update permissions: $label', async ({ user, allowed }) => {
    useAuthStore.setState({ user });
    renderFleet();
    await screen.findByText('FLAB-12');
    expect(Boolean(screen.queryByRole('combobox', { name: 'Estado operativo de FLAB-12' }))).toBe(allowed);
    if (!allowed) {
      expect(screen.getByText('FLAB-12').closest('article')!).toHaveTextContent('Disponible');
    }
    expect(api.patch).not.toHaveBeenCalled();
  });

  it('shows the current status and all options without expanding the row', async () => {
    renderFleet();
    const select = await findRowSelect();
    expect(select).toHaveValue('disponible');
    expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Disponible', 'En mantención', 'Fuera de servicio', 'Dado de baja',
    ]);
    const row = screen.getByText('FLAB-12').closest('article')!;
    expect(row.querySelector('details')).not.toHaveAttribute('open');
    expect(screen.queryByText('Propietario privado')).not.toBeInTheDocument();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it.each(['disponible', 'en_mantencion', 'fuera_de_servicio', 'dado_de_baja'] as const)(
    'saves %s through the existing partial update without copying private or unrelated fields',
    async (status) => {
      serverVehicles = [{ ...vehicle, estadoOperativo: status === 'disponible' ? 'dado_de_baja' : 'disponible', motivoBaja: null }];
      renderFleet();
      const select = await findRowSelect();
      fireEvent.change(select, { target: { value: status } });
      await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/fleet-vehicles/3', {
        estadoOperativo: status,
      }));
      await waitFor(() => expect(vi.mocked(api.get).mock.calls.filter(([url]) => url === '/fleet-vehicles')).toHaveLength(2));
      expect(api.delete).not.toHaveBeenCalled();
      expect(screen.getByText('FLAB-12').closest('article')!.querySelector('details')).not.toHaveAttribute('open');
    },
  );

  it('reverts the select and shows a useful error after a failed change, allowing a retry', async () => {
    vi.mocked(api.patch).mockRejectedValueOnce(new AxiosError('Network Error'));
    renderFleet();
    const select = await findRowSelect();
    fireEvent.change(select, { target: { value: 'fuera_de_servicio' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor. Intente nuevamente.');
    expect(select).toHaveValue('disponible');
    expect(select).toBeEnabled();
    fireEvent.change(select, { target: { value: 'fuera_de_servicio' } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('disables the select while saving and re-enables it after the refetch', async () => {
    const pending = deferred<AxiosResponse>();
    vi.mocked(api.patch).mockReturnValueOnce(pending.promise);
    renderFleet();
    const select = await findRowSelect();
    fireEvent.change(select, { target: { value: 'en_mantencion' } });
    await waitFor(() => expect(select).toBeDisabled());
    expect(select).toHaveAttribute('aria-busy', 'true');
    serverVehicles = [{ ...vehicle, estadoOperativo: 'en_mantencion' }];
    await act(async () => pending.resolve({ data: { fleetVehicle: { ...serverVehicles[0], documents: [] } } } as AxiosResponse));
    await waitFor(() => expect(select).toBeEnabled());
    expect(select).toHaveValue('en_mantencion');
  });

  it('refetches the active filter after a change so excluded vehicles leave the list', async () => {
    renderFleet();
    await screen.findByText('FLAB-12');
    fireEvent.change(screen.getByRole('combobox', { name: 'Estado operativo' }), { target: { value: 'disponible' } });
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/fleet-vehicles', expect.objectContaining({
      params: expect.objectContaining({ estado: 'disponible' }),
    })));
    fireEvent.change(await findRowSelect(), { target: { value: 'fuera_de_servicio' } });
    await screen.findByText('No se encontraron vehículos de flota');
    expect(api.get).toHaveBeenLastCalledWith('/fleet-vehicles', expect.objectContaining({
      params: expect.objectContaining({ estado: 'disponible' }),
    }));
    expect(screen.queryByText('FLAB-12')).not.toBeInTheDocument();
  });

  it('removes the select when flota.update is revoked', async () => {
    renderFleet();
    await findRowSelect();
    act(() => useAuthStore.setState({ user: { ...editor, permissions: [{ modulo: 'flota', accion: 'read' }] } }));
    expect(screen.queryByRole('combobox', { name: 'Estado operativo de FLAB-12' })).not.toBeInTheDocument();
    expect(screen.getByText('FLAB-12').closest('article')!).toHaveTextContent('Disponible');
    expect(api.patch).not.toHaveBeenCalled();
  });
});
