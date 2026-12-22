import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { configurationRecord, conflict, mount, quotation, quoteVehicle, response, signIn } from '../../../components/rentals/__tests__/rental-quotation-fixtures';
import RentACarNavigation, { rentACarTabs } from '../../../components/rentals/RentACarNavigation';
import { api } from '../../../lib/api';
import RentalQuotationEditorPage from '../RentalQuotationEditorPage';
import RentalQuotationsPage from '../RentalQuotationsPage';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

function Location() { const location = useLocation(); return <output aria-label="Ruta actual">{location.pathname}{location.search}{location.hash}</output>; }

function mountRoutes() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/rent-a-car/quotations']}>
    <Routes>
      <Route path="/rent-a-car/quotations" element={<RentalQuotationsPage />} />
      <Route path="/rent-a-car/quotations/new" element={<RentalQuotationEditorPage />} />
      <Route path="/rent-a-car/quotations/:id/edit" element={<RentalQuotationEditorPage />} />
    </Routes>
  </MemoryRouter></QueryClientProvider>);
}

describe('página de cotizaciones Rent a Car', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signIn();
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url.endsWith('/quotations')) return response({ items: [quotation()], total: 21, page: 1, pageSize: 20 });
      if (url.endsWith('/vehicles')) return response([quoteVehicle]);
      if (url.endsWith('/configuration')) return response(configurationRecord());
      return response(quotation());
    });
    vi.mocked(api.post).mockResolvedValue(response({ id: 70, codigo: 'RAC-26-70', estado: 'pendiente' }));
  });

  it('el selector compacto conserva las siete secciones, la selección y los filtros al navegar', () => {
    const onNavigate = vi.fn();
    render(<MemoryRouter initialEntries={['/rent-a-car?tab=configuracion&q=ABC&categoriaRentacar=sedan&fechaDesde=2026-12-01#agenda']}>
      <RentACarNavigation onNavigate={onNavigate} /><Location />
    </MemoryRouter>);
    const select = screen.getByRole('combobox', { name: 'Sección Rent a Car' });
    expect(select).toHaveValue('configuracion');
    expect(within(select).getAllByRole('option')).toHaveLength(7);
    for (const { value, label, path } of rentACarTabs) {
      fireEvent.change(select, { target: { value } });
      expect(select).toHaveValue(value);
      expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByLabelText('Ruta actual')).toHaveTextContent(
        `${path}?q=ABC&categoriaRentacar=sedan&fechaDesde=2026-12-01#agenda`,
      );
    }
    expect(onNavigate).toHaveBeenCalledTimes(7);
    expect(api.post).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('permite leer detalle con importes congelados y oculta acciones de escritura/exportación a solo lectura', async () => {
    signIn(['read']); mount(<RentalQuotationsPage />);
    await screen.findByRole('table', { name: 'Cotizaciones Rent a Car' });
    expect(screen.getByRole('heading', { name: 'Cotizaciones Rent a Car' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nueva cotización' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Acciones' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'PDF' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Editar ·/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalle · COT-RAC-26-18' }));
    const dialog = await screen.findByRole('dialog', { name: 'Detalle de cotización' });
    expect(within(dialog).getByText('$90.000')).toBeInTheDocument();
    expect(within(dialog).getByText('Silla original')).toBeInTheDocument();
    expect(screen.getByLabelText('Categoría Rent a Car')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled(); expect(api.put).not.toHaveBeenCalled();
  });

  it('exporta todos los filtros sin página y pagina con rótulo de cotizaciones', async () => {
    mount(<RentalQuotationsPage />); await screen.findByText('21 cotizaciones');
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/quotations', expect.objectContaining({ params: expect.objectContaining({ page: 2 }) })));
    fireEvent.change(screen.getByLabelText('Buscar cotización'), { target: { value: '  Cliente prueba  ' } });
    fireEvent.change(screen.getByLabelText('Categoría Rent a Car'), { target: { value: 'sedan' } });
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-31' } });
    const pdf = screen.getByRole('link', { name: 'PDF' });
    const url = new URL(pdf.getAttribute('href')!, 'http://localhost');
    expect(url.pathname).toBe('/api/rent-a-car/quotations/pdf'); expect(pdf).toHaveAttribute('target', '_blank');
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'Cliente prueba', categoriaRentacar: 'sedan', fechaDesde: '2026-12-01', fechaHasta: '2026-12-31' });
    expect(screen.getByRole('link', { name: 'Excel' }).getAttribute('href')).toContain('/quotations/excel?');
    expect(await screen.findByRole('link', { name: 'Ver PDF · COT-RAC-26-18' })).toHaveAttribute('href', '/api/rent-a-car/quotations/18/pdf');
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/rent-a-car/quotations', expect.objectContaining({ params: expect.objectContaining({ q: 'Cliente prueba', categoriaRentacar: 'sedan', page: 1 }) })));
  });

  it('requiere create y update para convertir y bloquea edición de cotizaciones reservadas', async () => {
    signIn(['read', 'update']); const view = mount(<RentalQuotationsPage />);
    expect(await screen.findByRole('link', { name: 'Editar · COT-RAC-26-18' })).toHaveAttribute('href', '/rent-a-car/quotations/18/edit');
    expect(screen.queryByRole('button', { name: 'Crear reserva · COT-RAC-26-18' })).not.toBeInTheDocument();
    view.unmount(); signIn(['read', 'create']); mount(<RentalQuotationsPage />);
    await screen.findByRole('table'); expect(screen.getByRole('link', { name: 'Nueva cotización' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Crear reserva · COT-RAC-26-18' })).not.toBeInTheDocument();
  });

  it('revisa vehículo, fechas, extras y total antes de convertir; usa snapshot y navega a reserva creada', async () => {
    mount(<><RentalQuotationsPage /><Location /></>);
    fireEvent.click(await screen.findByRole('button', { name: 'Crear reserva · COT-RAC-26-18' }));
    const dialog = await screen.findByRole('dialog', { name: 'Crear reserva' });
    expect(within(dialog).getByText('RACQ-01 · Toyota Hilux')).toBeInTheDocument();
    expect(within(dialog).getByText('Retiro · Hora de Chile · 24 h')).toBeInTheDocument();
    expect(within(dialog).getByText('Devolución · Hora de Chile · 24 h')).toBeInTheDocument();
    expect(within(dialog).getByText('10-12-26, 09:00')).toBeInTheDocument();
    expect(within(dialog).getByText('12-12-26, 09:00')).toBeInTheDocument();
    expect(within(dialog).getByText('Silla original')).toBeInTheDocument(); expect(within(dialog).getByText('$90.000')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar y crear reserva' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/quotations/18/reservation', { revision: 3 }));
    expect(api.post).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByLabelText('Ruta actual')).toHaveTextContent('/rent-a-car?tab=reservas&q=RAC-26-70'));
  });

  it('confirma cancelación con revisión y conserva diálogo tras error sin reintento automático', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(conflict('RENTAL_QUOTATION_REVISION', 'La cotización fue editada.'));
    mount(<RentalQuotationsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar cotización · COT-RAC-26-18' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancelar cotización' });
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar cancelación' }));
    await screen.findByText('La cotización fue editada.');
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/quotations/18/cancel', { revision: 3 });
    expect(within(dialog).getByRole('button', { name: 'Confirmar cancelación' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Actualizar cotización' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Confirmar cancelación' })).toBeEnabled());
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('reserva convertida conserva vínculo y no ofrece editar, cancelar ni convertir', async () => {
    const reserved = { ...quotation(), estado: 'reservada' as const, reservationCodigo: 'RAC-26-70', reservationId: 70 };
    vi.mocked(api.get).mockResolvedValue(response({ items: [reserved], total: 1, page: 1, pageSize: 20 }));
    mount(<RentalQuotationsPage />); await screen.findByText('1 cotización');
    expect(screen.getByRole('link', { name: 'Ver RAC-26-70' })).toHaveAttribute('href', '/rent-a-car?tab=reservas&q=RAC-26-70');
    expect(screen.queryByRole('button', { name: 'Editar · COT-RAC-26-18' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar cotización · COT-RAC-26-18' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Crear reserva · COT-RAC-26-18' })).not.toBeInTheDocument();
  });

  it('no exporta rangos de fechas inválidos y permite reintentar lista fallida', async () => {
    let failed = false;
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url.endsWith('/configuration')) return response(configurationRecord());
      if (!failed) { failed = true; throw new Error('offline'); }
      return response({ items: [quotation()], total: 1, page: 1, pageSize: 20 });
    });
    mount(<RentalQuotationsPage />); fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    await screen.findByRole('table');
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-12-31' } });
    fireEvent.change(screen.getByLabelText('Hasta'), { target: { value: '2026-12-01' } });
    expect(screen.getByRole('alert')).toHaveTextContent('La fecha final debe ser igual o posterior a la inicial.');
    expect(screen.queryByRole('link', { name: 'PDF' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Excel' })).not.toBeInTheDocument();
  });

  it('muestra error de vehículos dentro del formulario y permite recargar sin falso vacío', async () => {
    let fail = true;
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url.endsWith('/vehicles')) { if (fail) throw new Error('offline'); return response([quoteVehicle]); }
      if (url.endsWith('/configuration')) return response(configurationRecord());
      return response({ items: [], total: 0, page: 1, pageSize: 20 });
    });
    mountRoutes();
    expect(await screen.findByRole('link', { name: 'Nueva cotización' })).toHaveAttribute('href', '/rent-a-car/quotations/new');
    fireEvent.click(screen.getByRole('link', { name: 'Nueva cotización' }));
    expect(await screen.findByRole('heading', { name: 'Nueva cotización' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Nueva cotización' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Borrador local' } });
    const retry = await screen.findByRole('button', { name: 'Reintentar vehículos' });
    expect(screen.queryByText('Sin vehículos activos con tarifa para estos filtros.')).not.toBeInTheDocument();
    fail = false; fireEvent.click(retry);
    await screen.findByRole('button', { name: 'Seleccionar RACQ-01 · Toyota Hilux' });
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Borrador local');
  });

  it('no desmonta el editor al fallar recarga de tarifa y reintenta preservando todo el borrador', async () => {
    let fleetReads = 0;
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url.endsWith('/vehicles')) {
        fleetReads++;
        if (fleetReads === 2) throw new Error('offline');
        return response([{ ...quoteVehicle, tariffRevision: fleetReads > 2 ? 'c'.repeat(64) : quoteVehicle.tariffRevision }]);
      }
      if (url.endsWith('/configuration')) return response(configurationRecord());
      if (url.endsWith('/quotations')) return response({ items: [quotation()], total: 1, page: 1, pageSize: 20 });
      return response(quotation());
    });
    vi.mocked(api.put).mockRejectedValueOnce(conflict('RENTAL_TARIFF_CHANGED')).mockResolvedValue(response(quotation()));
    mountRoutes();
    fireEvent.click(await screen.findByRole('link', { name: 'Editar · COT-RAC-26-18' }));
    expect(await screen.findByRole('heading', { name: 'Editar cotización' })).toBeInTheDocument();
    await screen.findByLabelText('Cantidad de Silla infantil');
    fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Edición protegida' } });
    const price = screen.getByRole('textbox', { name: 'Precio por 24 horas' });
    expect(price).toBeEnabled();
    expect(price).toHaveValue('40.000');
    fireEvent.click(screen.getByRole('button', { name: 'Cliente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Actualizar tarifa y presupuesto' }));
    await screen.findByText('No se pudo actualizar la tarifa. Conservamos tus datos.');
    expect(price).toBeInTheDocument();
    expect(price).toHaveValue('40.000');
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Edición protegida');
    expect(screen.getByLabelText('Cantidad de Silla infantil')).toHaveValue(2);
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar tarifa y presupuesto' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled());
    expect(price).toBeEnabled();
    expect(price).toHaveValue('40.000');
    expect(api.put).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.put).mock.calls[1][1]).toMatchObject({ revision: 3, input: { nombre: 'Edición protegida', precioDiario: 40000, tariffRevision: 'c'.repeat(64) } });
  });
});
