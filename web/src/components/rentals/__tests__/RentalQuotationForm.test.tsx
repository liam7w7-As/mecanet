import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { configurationRecord, conflict, mount, quotation, quoteVehicle, response, signIn } from './rental-quotation-fixtures';
import { rentalConfigurationKeys } from '../../../hooks/useRentalConfiguration';
import { api } from '../../../lib/api';
import RentalQuotationForm from '../RentalQuotationForm';

import type { CreateRentalQuotation, UpdateRentalConfiguration } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

async function fill(page = false) {
  fireEvent.click(screen.getByRole('button', { name: 'Seleccionar RACQ-01 · Toyota Hilux' }));
  fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Cliente nuevo' } });
  fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'nuevo@example.com' } });
  fireEvent.change(screen.getByLabelText('Fecha y hora de retiro'), { target: { value: '2026-12-10T09:00' } });
  fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-12T09:00' } });
  if (page) {
    fireEvent.click(screen.getByRole('button', { name: 'Servicios' }));
    const addExtra = await screen.findByRole('button', { name: 'Agregar extra' });
    await waitFor(() => expect(addExtra).toBeEnabled());
  }
  else await screen.findByRole('checkbox', { name: /Silla infantil/ });
}
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar cotización' }));

describe('formulario de cotización Rent a Car', () => {
  beforeEach(() => {
    vi.resetAllMocks(); signIn();
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/vehicles') ? [quoteVehicle] : configurationRecord()));
    vi.mocked(api.post).mockResolvedValue(response(quotation()));
    vi.mocked(api.put).mockResolvedValue(response(quotation()));
  });

  it('mantiene los precios netos editables y agrega IVA una sola vez al total', async () => {
    mount(<RentalQuotationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />); await fill();
    fireEvent.click(screen.getByRole('checkbox', { name: /Silla infantil/ }));
    fireEvent.change(screen.getByLabelText('Cantidad de Silla infantil'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'aeropuerto' } });
    fireEvent.change(screen.getByLabelText('Lugar de devolución'), { target: { value: 'aeropuerto' } });
    expect(screen.getByRole('checkbox', { name: /Entrega fuera de central/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Entrega fuera de central/ })).toBeDisabled();
    const budget = screen.getByRole('region', { name: 'Presupuesto' });
    expect(within(budget).getByText('$143.000')).toBeInTheDocument();
    expect(within(budget).getByText(/\$4.000 × 2 × 2 días/)).toBeInTheDocument();
    expect(within(budget).getByText('IVA')).toBeInTheDocument();
    expect(within(budget).getByText('$27.170')).toBeInTheDocument();
    expect(within(budget).getByText('$170.170')).toBeInTheDocument();
    save();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/quotations', expect.objectContaining({
      configurationRevision: 7, tariffRevision: 'a'.repeat(64), precioDiario: 50000,
      retiroAt: '2026-12-10T12:00:00.000Z', devolucionAt: '2026-12-12T12:00:00.000Z',
      cargos: ['entrega', 'devolucion'], extras: [{ conceptoId: 'silla', cantidad: 2 }],
      lugarRetiro: 'Aeropuerto', lugarDevolucion: 'Aeropuerto',
    })));
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('actualiza el precio y la etiqueta de la devolución incluida al cruzar la hora de cierre', async () => {
    const config = configurationRecord();
    config.configuration.horario = { dias: { sabado: { desde: '09:00', hasta: '18:00' } }, feriados: [] };
    config.configuration.lugares[1].devolucionFueraHorario = 21000;
    const entry = { ...quoteVehicle, tarifa: { ...quoteVehicle.tarifa!, incluidos: ['devolucion'] } };
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/vehicles') ? [entry] : config));
    mount(<RentalQuotationForm vehicles={[entry]} onClose={vi.fn()} />); await fill();
    fireEvent.change(screen.getByLabelText('Lugar de devolución'), { target: { value: 'aeropuerto' } });
    const service = screen.getByRole('checkbox', { name: /Devolución fuera de central.*Incluido/ });
    expect(service).toBeChecked();
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('Horario normal · $0 · Incluido');
    fireEvent.change(screen.getByLabelText('Hora de devolución'), { target: { value: '21' } });
    expect(screen.getByLabelText('Cargo de devolución')).toHaveTextContent('Fuera de horario · $21.000');
    expect(service).toHaveAccessibleName(/21.000.*Por lugar/);
    expect(service).not.toHaveAccessibleName(/Incluido/);
    expect(screen.getByRole('region', { name: 'Presupuesto' })).toHaveTextContent('$203.490');
    save();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/quotations',
      expect.objectContaining({ horarioDevolucion: 'fueraHorario', lugarDevolucionId: 'aeropuerto', cargos: ['devolucion'] })));
  });

  it('reconoce el lugar por nombre en una cotización anterior sin ID y permite clasificarlo sin horario semanal', async () => {
    const previous = quotation();
    previous.input.lugarDevolucion = '  AEROPUERTO ';
    const config = configurationRecord();
    config.configuration.lugares[1].devolucionFueraHorario = 18000;
    vi.mocked(api.get).mockResolvedValue(response(config));
    mount(<RentalQuotationForm quote={previous} vehicles={[quoteVehicle]} onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByLabelText('Lugar de devolución')).toHaveValue('aeropuerto'));
    fireEvent.change(screen.getByLabelText('Horario de devolución'), { target: { value: 'fueraHorario' } });
    expect(screen.getByLabelText('Lugar de devolución')).toHaveDisplayValue('Aeropuerto · $18.000');
    fireEvent.click(screen.getByText('Desglose del presupuesto'));
    expect(screen.getByRole('region', { name: 'Total actual al guardar' })).toHaveTextContent('$18.000');
    expect(screen.getByRole('region', { name: 'Precios originales' })).not.toHaveTextContent('$18.000');
  });

  it('usa bloques de 24 h y recalcula el cargo al cambiar de lugar sin dejar el anterior', async () => {
    mount(<RentalQuotationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />); await fill();
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-11T09:01' } });
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'aeropuerto' } });
    expect(screen.getByRole('checkbox', { name: /Entrega fuera de central/ })).toBeChecked();
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'central' } });
    expect(screen.getByRole('checkbox', { name: /Entrega fuera de central/ })).not.toBeChecked();
    expect(within(screen.getByRole('region', { name: 'Presupuesto' })).getAllByText('$100.000')).toHaveLength(2);
    save(); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.post).mock.calls[0][1]).toMatchObject({ lugarRetiro: 'Central', lugarDevolucion: 'Central', cargos: [] });
    expect(vi.mocked(api.post).mock.calls[0][1]).toHaveProperty('lugarRetiroId', 'central');
  });

  it('aplica duraciones rápidas y copia el lugar cobrando siempre por día sin consultar UF', async () => {
    const monthlyVehicle = { ...quoteVehicle, tarifa: { ...quoteVehicle.tarifa!, precioSemanal: 200_000, precioMensualUF: 40 } };
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/uf')
      ? { fecha: '2026-12-10', valor: 40_000, fuente: 'findic.cl' } : configurationRecord()));
    mount(<RentalQuotationForm vehicles={[monthlyVehicle]} onClose={vi.fn()} />);
    await fill();
    fireEvent.click(screen.getByRole('button', { name: '1 semana' }));
    expect(screen.getByLabelText('Fecha y hora de devolución')).toHaveValue('2026-12-17T09:00');
    expect(screen.getByRole('button', { name: '1 semana' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: 'Presupuesto' })).toHaveTextContent('$350.000');

    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: 'aeropuerto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Usar lugar de retiro' }));
    expect(screen.getByLabelText('Lugar de devolución')).toHaveValue('aeropuerto');
    fireEvent.click(screen.getByRole('button', { name: '30 días' }));
    const budget = await screen.findByRole('region', { name: 'Presupuesto' });
    expect(budget).toHaveTextContent('$50.000 × 30 días');
    expect(budget).not.toHaveTextContent('UF de referencia');
    expect(budget).toHaveTextContent('$1.527.000');
    save();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/quotations', expect.objectContaining({
      lugarRetiroId: 'aeropuerto', lugarDevolucionId: 'aeropuerto', descuento: null,
    })));
    expect(vi.mocked(api.get).mock.calls.some(([url]) => url.endsWith('/uf'))).toBe(false);
  });

  it('en página completa muestra la selección a la derecha y permite editarla sin modal', async () => {
    mount(<RentalQuotationForm layout="page" vehicles={[quoteVehicle]} onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog', { name: 'Nueva cotización' })).not.toBeInTheDocument();
    await fill(true);
    const panel = screen.getByRole('region', { name: 'Selección actual' });
    expect(within(panel).getByText(/RACQ-01 · Toyota Hilux/)).toBeInTheDocument();
    expect(within(panel).getByText('Cliente nuevo')).toBeInTheDocument();
    expect(screen.queryByLabelText('Cantidad de Silla infantil')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar extra' }));
    fireEvent.change(screen.getByLabelText('Extra'), { target: { value: 'silla' } });
    expect(await within(panel).findByText('Silla infantil')).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Aumentar cantidad de Silla infantil' }));
    expect(within(panel).getByText('2')).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Quitar Silla infantil' }));
    await waitFor(() => expect(within(panel).queryByText('Silla infantil')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Guardar cotización' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cliente' }));
    expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeEnabled();
  });

  it('lleva el foco al inicio del paso nuevo y conserva los datos al avanzar y volver', async () => {
    const scroll = vi.fn();
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
    try {
      mount(<RentalQuotationForm layout="page" vehicles={[quoteVehicle]} onClose={vi.fn()} />);
      expect(document.getElementById('rental-quote-vehiculo')).not.toHaveFocus();
      await fill(true);
      expect(document.getElementById('rental-quote-servicios')).toHaveFocus();
      expect(scroll).toHaveBeenLastCalledWith({ block: 'start' });

      fireEvent.click(screen.getByRole('button', { name: 'Cliente' }));
      expect(document.getElementById('rental-quote-cliente')).toHaveFocus();
      expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente nuevo');
      const navigation = within(screen.getByRole('navigation', { name: 'Pasos de la cotización' }));
      fireEvent.click(navigation.getByRole('button', { name: /Atrás/ }));
      expect(document.getElementById('rental-quote-servicios')).toHaveFocus();
      fireEvent.click(navigation.getByRole('button', { name: /Continuar/ }));
      expect(document.getElementById('rental-quote-cliente')).toHaveFocus();
      expect(screen.getByLabelText('Correo')).toHaveValue('nuevo@example.com');
      const sections = within(screen.getByRole('navigation', { name: 'Secciones de la cotización' }));
      fireEvent.click(sections.getByRole('button', { name: /^Total / }));
      expect(screen.getByRole('complementary', { name: 'Resumen de la cotización' })).toHaveFocus();
      expect(scroll).toHaveBeenLastCalledWith({ block: 'start' });
      expect(sections.getByRole('button', { name: 'Cliente' })).toHaveAttribute('aria-current', 'step');
      expect(screen.getByLabelText('Correo')).toHaveValue('nuevo@example.com');
      expect(api.post).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', original);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });

  it('avisa cuando el vehículo ya está reservado en el rango elegido', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/vehicles')
      ? [quoteVehicle]
      : url.endsWith('/calendar') ? {
        mes: '2026-12', dias: 31, vehiculos: [],
        reservas: [{
          id: 1, codigo: 'RAC-26-1', fleetVehicleId: 8, cliente: 'Otro cliente', estado: 'activo',
          retiroAt: '2026-12-11T12:00:00.000Z', devolucionAt: '2026-12-13T12:00:00.000Z', entregadoAt: null, devueltoAt: null,
          finOcupacionAt: '2026-12-13T12:00:00.000Z', lugarRetiro: 'Central', lugarDevolucion: 'Central', total: 1000, recargo: 0,
        }],
      } : configurationRecord()));
    mount(<RentalQuotationForm layout="page" vehicles={[quoteVehicle]} onClose={vi.fn()} />);
    await fill(true);
    expect(await screen.findByText(/ya tiene una reserva que se cruza/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Fecha y hora de retiro'), { target: { value: '2026-12-20T09:00' } });
    fireEvent.change(screen.getByLabelText('Fecha y hora de devolución'), { target: { value: '2026-12-21T09:00' } });
    await waitFor(() => expect(screen.queryByText(/ya tiene una reserva que se cruza/)).not.toBeInTheDocument());
  });

  it('registra un cliente de Rent a Car desde la cotización y lo deja seleccionado', async () => {
    vi.mocked(api.post).mockResolvedValueOnce(response({
      id: 90, nombre: 'Cliente exclusivo', rut: null, email: 'rent@example.net', telefono: '',
    }));
    mount(<RentalQuotationForm layout="page" vehicles={[quoteVehicle]} onClose={vi.fn()} />);
    await fill(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cliente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar cliente' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Nuevo cliente' }));
    fireEvent.change(dialog.getByLabelText('Nombre completo'), { target: { value: 'Cliente exclusivo' } });
    fireEvent.change(dialog.getByLabelText('Correo'), { target: { value: 'rent@example.net' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Guardar cliente' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Nuevo cliente' })).not.toBeInTheDocument());
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/quotations/clients', expect.objectContaining({ nombre: 'Cliente exclusivo' }));
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente exclusivo');
    save();
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/rent-a-car/quotations', expect.objectContaining({
      clientId: null, rentalClientId: 90, email: 'rent@example.net',
    })));
  });

  it('agrega un lugar desde la misma lista y lo deja seleccionado', async () => {
    let record = configurationRecord();
    vi.mocked(api.put).mockImplementation(async (url, body) => {
      if (url === '/rent-a-car/configuration') {
        const input = body as UpdateRentalConfiguration;
        record = { ...record, revision: input.expectedRevision + 1, configuration: input.configuration };
        return response(record);
      }
      return response(quotation());
    });
    mount(<RentalQuotationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />); await fill();
    fireEvent.change(screen.getByLabelText('Lugar de retiro'), { target: { value: '__new' } });
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Sucursal Sur' } });
    fireEvent.change(screen.getByLabelText('Entrega'), { target: { value: '5000' } });
    fireEvent.change(screen.getByLabelText('Devolución'), { target: { value: '6000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar lugar' }));
    await waitFor(() => expect((screen.getByLabelText('Lugar de retiro') as HTMLSelectElement).value).toContain('lugar-'));
    expect(api.put).toHaveBeenCalledWith('/rent-a-car/configuration', expect.objectContaining({
      expectedRevision: 7,
      configuration: expect.objectContaining({ lugares: expect.arrayContaining([expect.objectContaining({ nombre: 'Sucursal Sur', entrega: 5000, devolucion: 6000 })]) }),
    }));
    expect(screen.queryByText('Nuevo lugar · retiro')).not.toBeInTheDocument();
  });

  it('refresca configuración tras 409 sin perder borrador ni enviar automáticamente', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(conflict('RENTAL_CONFIGURATION_CHANGED'));
    mount(<RentalQuotationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />); await fill();
    fireEvent.click(screen.getByRole('checkbox', { name: /Silla infantil/ }));
    fireEvent.change(screen.getByLabelText('Cantidad de Silla infantil'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Precio por 24 horas'), { target: { value: '47000' } });
    save(); const refresh = await screen.findByRole('button', { name: 'Actualizar servicios y total' });
    expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeDisabled();
    const next = configurationRecord(); next.revision = 8;
    vi.mocked(api.get).mockResolvedValue(response(next)); fireEvent.click(refresh);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeEnabled());
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente nuevo');
    expect(screen.getByLabelText('Cantidad de Silla infantil')).toHaveValue(2);
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('47.000');
    expect(api.post).toHaveBeenCalledTimes(1);
    save(); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    const bodies = vi.mocked(api.post).mock.calls.map((call) => call[1] as CreateRentalQuotation);
    expect(bodies[1]).toMatchObject({ configurationRevision: 8, requestId: bodies[0].requestId, precioDiario: 47000 });
  });

  it('mantiene el bloqueo tras fallar recarga de tarifa y conserva campos al recargar con hash nuevo', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(conflict('RENTAL_TARIFF_CHANGED'));
    const next = { ...quoteVehicle, tariffRevision: 'b'.repeat(64), tarifa: { ...quoteVehicle.tarifa!, conceptos: { silla: 6000 } } };
    let failed = false;
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url.endsWith('/vehicles')) {
        if (!failed) { failed = true; throw new Error('offline'); }
        return response([next]);
      }
      return response(configurationRecord());
    });
    mount(<RentalQuotationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />); await fill();
    fireEvent.click(screen.getByRole('checkbox', { name: /Silla infantil/ }));
    fireEvent.change(screen.getByLabelText('Cantidad de Silla infantil'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Precio por 24 horas'), { target: { value: '47000' } });
    save(); fireEvent.click(await screen.findByRole('button', { name: 'Actualizar tarifa y presupuesto' }));
    await screen.findByText('No se pudo actualizar la tarifa. Conservamos tus datos.');
    expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar tarifa y presupuesto' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeEnabled());
    expect(screen.getByLabelText('Correo')).toHaveValue('nuevo@example.com');
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('47.000');
    expect(screen.getByLabelText('Cantidad de Silla infantil')).toHaveValue(2);
    expect(within(screen.getByRole('region', { name: 'Presupuesto' })).getByText('$118.000')).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1); save();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.post).mock.calls[1][1]).toMatchObject({ tariffRevision: 'b'.repeat(64), precioDiario: 47000 });
    const bodies = vi.mocked(api.post).mock.calls.map((call) => call[1] as CreateRentalQuotation);
    expect(bodies[1].requestId).toBe(bodies[0].requestId);
  });

  it('no guarda con configuración fallida ni usa precios de respaldo', async () => {
    vi.mocked(api.get).mockRejectedValueOnce(new Error('offline'));
    mount(<RentalQuotationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar RACQ-01 · Toyota Hilux' }));
    fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Borrador' } });
    const retry = await screen.findByRole('button', { name: 'Reintentar configuración' });
    expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeDisabled();
    expect(screen.queryByRole('region', { name: 'Presupuesto' })).not.toBeInTheDocument();
    fireEvent.submit(screen.getByRole('button', { name: 'Guardar cotización' }).closest('form')!);
    expect(api.post).not.toHaveBeenCalled(); fireEvent.click(retry);
    await screen.findByRole('checkbox', { name: /Silla infantil/ });
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Borrador');
  });

  it('edita desde input, conserva precios originales y envía revisión inicial sin sobrescribir conflicto', async () => {
    const original = quotation();
    vi.mocked(api.put).mockRejectedValueOnce(conflict('RENTAL_QUOTATION_REVISION', 'Otra persona editó la cotización.'));
    mount(<RentalQuotationForm quote={original} vehicles={[quoteVehicle]} onClose={vi.fn()} />);
    await screen.findByRole('checkbox', { name: /Silla infantil/ });
    expect(screen.getByLabelText('Nombre completo')).toHaveValue(original.input.nombre);
    expect(screen.getByLabelText('Precio por 24 horas')).toHaveValue('40.000');
    expect(within(screen.getByRole('region', { name: 'Precios originales' })).getByText('$90.000')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Total actual al guardar' })).getByText('$97.000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await screen.findByText('Otra persona editó la cotización.');
    expect(api.put).toHaveBeenCalledWith('/rent-a-car/quotations/18', expect.objectContaining({ revision: 3,
      input: expect.objectContaining({ requestId: original.input.requestId, precioDiario: 40000, configurationRevision: 7, tariffRevision: 'a'.repeat(64) }) }));
    fireEvent.change(screen.getByLabelText('Nombre completo'), { target: { value: 'Borrador protegido' } });
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    expect(screen.getByLabelText('Correo')).toHaveValue('cliente@example.com');
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(original.detalle.total).toBe(90000); expect(original.input.precioDiario).toBe(40000);
  });

  it('permite corregir vehículo ante CONFLICT sin cerrar ni perder cliente', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(conflict('CONFLICT', 'El vehículo ya no está disponible.'));
    const second = { ...quoteVehicle, id: 9, patente: 'RACQ-02', tarifa: { ...quoteVehicle.tarifa!, tamano: 'M' as const } };
    mount(<RentalQuotationForm vehicles={[quoteVehicle, second]} onClose={vi.fn()} />); await fill(); save();
    await screen.findByText('El vehículo ya no está disponible.');
    fireEvent.click(screen.getByRole('button', { name: 'Seleccionar RACQ-02 · Toyota Hilux' }));
    expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeEnabled();
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Cliente nuevo');
    save(); await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.post).mock.calls[1][1]).toMatchObject({ fleetVehicleId: 9, nombre: 'Cliente nuevo' });
  });

  it('conserva extra desactivado al refrescar y exige retirarlo explícitamente', async () => {
    const { client } = mount(<RentalQuotationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />); await fill();
    fireEvent.click(screen.getByRole('checkbox', { name: /Silla infantil/ }));
    const next = configurationRecord(); next.configuration.conceptos.find((concept) => concept.id === 'silla')!.activo = false;
    act(() => { client.setQueryData(rentalConfigurationKeys.configuration, next); });
    expect(await screen.findByText(/Cambió un cargo seleccionado/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Quitar extra no disponible: silla' }));
    expect(screen.getByRole('button', { name: 'Guardar cotización' })).toBeEnabled();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('filtra por categoría, descarta sin tarifa y amplía solo foto protegida con Escape y foco', async () => {
    const pickup = { ...quoteVehicle, categoriaRentacar: 'pickup-24' };
    const second = { ...quoteVehicle, id: 9, patente: 'RACQ-02', categoriaRentacar: 'sedan', fotoUrl: 'https://external.invalid/image.jpg' };
    mount(<RentalQuotationForm vehicles={[pickup, second, { ...quoteVehicle, id: 10, patente: 'SIN-TARIFA', tarifa: null }]} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Seleccionar SIN-TARIFA/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ampliar foto de RACQ-02' })).not.toBeInTheDocument();
    await screen.findByRole('option', { name: 'PICKUP 2.4' });
    fireEvent.change(screen.getByLabelText('Categoría Rent a Car'), { target: { value: 'pickup-24' } });
    expect(screen.queryByRole('button', { name: /Seleccionar RACQ-02/ })).not.toBeInTheDocument();
    const thumbnail = screen.getByRole('button', { name: 'Ampliar foto de RACQ-01' }); thumbnail.focus(); fireEvent.click(thumbnail);
    const photoDialog = screen.getByRole('dialog', { name: 'Foto del vehículo' });
    expect(within(photoDialog).getByRole('img')).toHaveAttribute('src', '/api/rent-a-car/vehicles/8/photo');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Foto del vehículo' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Nueva cotización' })).toBeInTheDocument(); expect(thumbnail).toHaveFocus();
    fireEvent.error(screen.getByAltText('Toyota Hilux · RACQ-01'));
    expect(screen.queryByRole('button', { name: 'Ampliar foto de RACQ-01' })).not.toBeInTheDocument();
  });

  it('exige correo válido y no crea clientes al seleccionar contacto existente', async () => {
    vi.mocked(api.get).mockImplementation(async (url) => response(url.endsWith('/clients')
      ? [{ id: 4, nombre: 'Contacto guardado', rut: '123', email: '', telefono: '555' }] : configurationRecord()));
    mount(<RentalQuotationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />); await fill();
    fireEvent.change(screen.getByLabelText('Buscar cliente por nombre o RUT'), { target: { value: 'Contacto' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Contacto guardado · 123' }));
    expect(screen.getByLabelText('Nombre completo')).toHaveValue('Contacto guardado');
    expect(screen.getByLabelText('Correo')).toBeRequired(); save(); expect(api.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Correo'), { target: { value: 'contacto@example.com' } }); save();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith('/rent-a-car/quotations', expect.objectContaining({ clientId: 4, email: 'contacto@example.com' }));
  });

  it('protege cambios con confirmación al cerrar y bloquea cierre durante guardado', async () => {
    const close = vi.fn(); let finish!: (value: ReturnType<typeof response>) => void;
    vi.mocked(api.post).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    mount(<RentalQuotationForm vehicles={[quoteVehicle]} onClose={close} />); await fill();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('alertdialog', { name: 'Descartar edición' })).toBeInTheDocument(); expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir editando' })); save();
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled(); fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled(); await act(async () => finish(response(quotation())));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });
});
