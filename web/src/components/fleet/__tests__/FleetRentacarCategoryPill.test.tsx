import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import { useAuthStore } from '../../../stores/auth.store';
import FleetVehiclesTab from '../FleetVehiclesTab';

import type { UserPublic } from '../../../stores/auth.store';
import type { FleetRentacarCategory, FleetVehicle } from '../../../types/entities';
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

const vehicle: FleetVehicle = {
  id: 3, patente: 'FLAB12', codigoInterno: 'FLT-003', marca: 'Toyota', modelo: 'Hilux', ano: 2024,
  color: null, vinChasis: null, motor: null, kilometraje: 1000, combustible: 'diesel',
  transmision: 'manual', estadoOperativo: 'disponible', sucursal: null, responsable: 'Encargado',
  categoriaRentacar: 'sedan-base', categoriaRentacarNombre: 'Sedán',
  documentSummary: { total: 0, expired: 0, expiringSoon: 0, nextExpiry: null },
  createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z',
};

const editor: UserPublic = {
  id: 7, role: 'jefe', nombre: 'Encargado de Flota', email: 'fleet@example.test',
  permissions: [
    { modulo: 'flota', accion: 'read' },
    { modulo: 'flota', accion: 'update' },
  ],
};

const catalogUrl = '/fleet-vehicles/rentacar-categories';
let client: QueryClient;
let serverVehicle: FleetVehicle;

const mount = (children: ReactNode) => render(
  <QueryClientProvider client={client}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>,
);
const categoryPill = () => screen.getByRole('combobox', { name: 'Categoría Rent a Car de FLAB-12' });

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  serverVehicle = { ...vehicle };
  useAuthStore.setState({ user: editor, isAuthenticated: true, isLoading: false });
  vi.mocked(api.get).mockImplementation(async (url) => {
    if (url === catalogUrl) return { data: { items: categories } } as AxiosResponse;
    if (url === '/fleet-vehicles') {
      return {
        data: { items: [serverVehicle], total: 1, totalPages: 1, page: 1, pageSize: 20 },
      } as AxiosResponse;
    }
    throw new Error(`GET inesperado: ${url}`);
  });
  vi.mocked(api.patch).mockImplementation(async (_url, payload) => {
    const data = payload as { categoriaRentacar?: string | null };
    serverVehicle = {
      ...serverVehicle,
      categoriaRentacar: data.categoriaRentacar ?? null,
      categoriaRentacarNombre: categories.find((category) => category.id === data.categoriaRentacar)?.nombre ?? null,
    };
    return { data: { fleetVehicle: serverVehicle } } as AxiosResponse;
  });
});

afterEach(() => { cleanup(); client.clear(); });

describe('Flota · píldora de categoría Rent a Car', () => {
  it('cambia la categoría desde la fila sin abrir el modal de edición', async () => {
    mount(<FleetVehiclesTab />);
    const pill = await screen.findByRole('combobox', { name: 'Categoría Rent a Car de FLAB-12' });
    expect(pill).toHaveValue('sedan-base');

    fireEvent.change(pill, { target: { value: 'suv-full' } });

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/fleet-vehicles/3', { categoriaRentacar: 'suv-full' }));
    expect(api.post).not.toHaveBeenCalled();
    // El cambio se aplica en la fila: no se abre el modal de edición.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(categoryPill()).toHaveValue('suv-full'));
  });

  it('quita la categoría enviando null', async () => {
    mount(<FleetVehiclesTab />);
    const pill = await screen.findByRole('combobox', { name: 'Categoría Rent a Car de FLAB-12' });
    expect(within(pill).getByRole('option', { name: 'Sin categoría' })).toBeInTheDocument();

    fireEvent.change(pill, { target: { value: '' } });

    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/fleet-vehicles/3', { categoriaRentacar: null }));
  });

  it('conserva la categoría inactiva visible pero no permite reasignarla', async () => {
    serverVehicle = { ...vehicle, categoriaRentacar: 'legacy-pickup', categoriaRentacarNombre: 'Camioneta histórica' };
    mount(<FleetVehiclesTab />);
    const pill = await screen.findByRole('combobox', { name: 'Categoría Rent a Car de FLAB-12' });
    expect(pill).toHaveValue('legacy-pickup');
    expect(within(pill).getByRole('option', { name: 'Camioneta histórica (inactiva)' })).toBeDisabled();

    fireEvent.change(pill, { target: { value: 'suv-full' } });
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/fleet-vehicles/3', { categoriaRentacar: 'suv-full' }));
  });

  it('vuelve al valor confirmado y avisa cuando el guardado falla', async () => {
    vi.mocked(api.patch).mockRejectedValueOnce(new Error('Sin conexión'));
    mount(<FleetVehiclesTab />);
    const pill = await screen.findByRole('combobox', { name: 'Categoría Rent a Car de FLAB-12' });

    fireEvent.change(pill, { target: { value: 'suv-full' } });

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => expect(pill).toHaveValue('sedan-base'));
  });

  it('muestra el texto de categoría y no la píldora sin permiso de edición', async () => {
    useAuthStore.setState({ user: { ...editor, permissions: [{ modulo: 'flota', accion: 'read' }] } });
    mount(<FleetVehiclesTab />);
    expect(await screen.findByText('Rent a Car: Sedán')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Categoría Rent a Car de FLAB-12' })).not.toBeInTheDocument();
  });

  it('degrada a la categoría actual si el catálogo no se puede cargar', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url === catalogUrl) throw new Error('Catálogo no disponible');
      if (url === '/fleet-vehicles') {
        return { data: { items: [serverVehicle], total: 1, totalPages: 1, page: 1, pageSize: 20 } } as AxiosResponse;
      }
      throw new Error(`GET inesperado: ${url}`);
    });
    mount(<FleetVehiclesTab />);
    const pill = await screen.findByRole('combobox', { name: 'Categoría Rent a Car de FLAB-12' });
    await waitFor(() => expect(pill).toBeDisabled());
    expect(pill).toHaveValue('sedan-base');
    expect(within(pill).getByRole('option', { name: 'Sedán' })).toBeInTheDocument();
  });
});
