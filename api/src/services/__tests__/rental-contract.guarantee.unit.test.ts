import { createDefaultRentalConfiguration } from '@unithor/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { prepareRentalContractGuarantee } from '../rental-guarantee.service.js';

import type { RentalBooking } from '../../models/Rental.js';
import type { RentalConfiguration, RentalContractFields } from '@unithor/shared';

const mocks = vi.hoisted(() => ({ configuration: vi.fn(), vehicle: vi.fn() }));
vi.mock('../rental-configuration.service.js', () => ({ getRentalConfiguration: mocks.configuration }));
vi.mock('../../models/FleetVehicle.js', () => ({ FleetVehicle: { findByPk: mocks.vehicle } }));

let configuration: RentalConfiguration;
const booking = (category: string | null | undefined = 'sedan') => ({ fleetVehicleId: 12,
  detalle: { categoriaRentacar: category, seguro: { id: 'full' } } }) as RentalBooking;
const fields = (): RentalContractFields => ({ nombre: 'Cliente', rut: '', email: '', telefono: '', domicilio: '',
  conductor: { nombre: 'Cliente', licencia: '', clase: '', vencimiento: '' }, conductoresAdicionales: [],
  kilometrajeSalida: null, combustibleSalida: '', montoGarantia: null, ultimosCuatro: '', autorizacion: '', notas: '', condiciones: '' });

beforeEach(() => {
  vi.resetAllMocks(); configuration = createDefaultRentalConfiguration();
  mocks.configuration.mockImplementation(async () => ({ configuration }));
  mocks.vehicle.mockResolvedValue({ categoriaRentacar: 'van' });
});

describe('Aplicación de garantías en contratos', () => {
  it('prepara la garantía por categoría para reservas y contratos directos nuevos', async () => {
    expect(await prepareRentalContractGuarantee(booking(), fields())).toMatchObject({
      montoGarantia: 400000, garantiaTarifaId: 'seguro-a', garantiaCategoriaId: 'sedan', garantiaNombre: 'Seguro A',
    });
    expect(mocks.vehicle).not.toHaveBeenCalled();
  });
  it('consulta la categoría de Flota solo para reservas antiguas sin ese dato', async () => {
    const old = booking(); delete old.detalle.categoriaRentacar;
    expect(await prepareRentalContractGuarantee(old, fields())).toMatchObject({ montoGarantia: 800000, garantiaCategoriaId: 'van' });
    expect(mocks.vehicle).toHaveBeenCalledWith(12, expect.objectContaining({ attributes: ['categoriaRentacar'] }));
    expect(await prepareRentalContractGuarantee(booking(null), fields())).toMatchObject({ montoGarantia: null });
  });
  it('ignora los importes manuales y actualiza borradores según el tarifario', async () => {
    const manual = { ...fields(), montoGarantia: 350000 };
    expect(await prepareRentalContractGuarantee(booking(), manual)).toMatchObject({ montoGarantia: 400000 });
    const saved = await prepareRentalContractGuarantee(booking(), fields());
    configuration.garantias![0].montosPorCategoria.sedan = 900000;
    expect(await prepareRentalContractGuarantee(booking(), saved)).toMatchObject({ montoGarantia: 900000 });
    configuration.garantias![0].activo = false;
    await expect(prepareRentalContractGuarantee(booking(), saved)).rejects.toMatchObject({ statusCode: 422 });
  });
  it('no permite usar un importe manual si la categoría no tiene garantía configurada', async () => {
    configuration.garantias = [];
    expect(await prepareRentalContractGuarantee(booking(), { ...fields(), montoGarantia: 500000 }))
      .toMatchObject({ montoGarantia: null, garantiaTarifaId: null, garantiaCategoriaId: null });
  });
  it('valida el seguro y la categoría en la selección y usa los nombres del servidor', async () => {
    configuration.seguros = [{ id: 'full', nombre: 'Full', descripcion: '', precio: 0, cobro: 'unico', activo: true }];
    configuration.garantias!.push({ id: 'full', nombre: 'Garantía completa', seguroId: 'full', activo: true, montosPorCategoria: { sedan: 200000 } });
    const selected = await prepareRentalContractGuarantee(booking(), { ...fields(), garantiaTarifaId: 'full', garantiaNombre: 'Nombre adulterado' });
    expect(selected).toMatchObject({ garantiaNombre: 'Garantía completa', montoGarantia: 200000 });
    await expect(prepareRentalContractGuarantee(booking('van'), { ...fields(), garantiaTarifaId: 'full' })).rejects.toMatchObject({ statusCode: 422 });
    await expect(prepareRentalContractGuarantee(booking(), { ...fields(), garantiaTarifaId: 'seguro-a', garantiaCategoriaId: 'van' })).rejects.toMatchObject({ statusCode: 422 });
  });
});
