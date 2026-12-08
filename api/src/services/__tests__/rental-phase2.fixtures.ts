import { createDefaultRentalConfiguration, rentalRateCardSchema } from '@unithor/shared';

import type { CreateRentalReservation, RentalBookingDetails, RentalConfiguration, RentalContractFields, RentalTariff } from '@unithor/shared';

export const phase2Configuration = (): RentalConfiguration => ({
  ...createDefaultRentalConfiguration(),
  tarifas: [rentalRateCardSchema.parse({
    id: 'sedan-plan', nombre: 'Plan Sedán', categoriaRentacar: 'sedan',
    precioDiario: 7000, modoPrecio: 'factor', precioBase: 10000, factor: 4.5,
    tramos: [{ desdeDias: 1, hastaDias: 2, precioDiario: 45000 }, { desdeDias: 3, hastaDias: null, precioDiario: 40000 }],
    seguroIncluidoId: 'basic', seguroObligatorio: true,
  })],
  seguros: [
    { id: 'basic', nombre: 'Seguro básico guardado', descripcion: 'Responsabilidad civil guardada.', activo: true, precio: 2000, cobro: 'unico', categorias: ['sedan'] },
    { id: 'full', nombre: 'Cobertura completa guardada', descripcion: 'Daños y robo según póliza guardada.', activo: true, precio: 5000, cobro: 'diario', categorias: ['sedan'], preciosPorCategoria: { sedan: 3000 }, deducible: '10 UF' },
    { id: 'suv-cover', nombre: 'Seguro SUV', descripcion: 'Cobertura SUV.', activo: true, precio: 1000, cobro: 'unico', categorias: ['suv-m'] },
  ],
});

export const phase2Input = (patch: Partial<CreateRentalReservation> = {}): CreateRentalReservation => {
  const start = Date.now() + 86400000;
  return {
    requestId: 'f8cc00a5-559a-41d3-990d-47f5f08abca8', fleetVehicleId: 7, clientId: null,
    nombre: 'Cliente de prueba', rut: '12345', email: 'cliente@example.com', telefono: '12345',
    retiroAt: new Date(start).toISOString(), devolucionAt: new Date(start + 3 * 86400000).toISOString(),
    lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 12345, cargos: [], seguroId: 'full',
    configurationRevision: 1, notas: '', ...patch,
  };
};

export const phase2LegacyTariff = (): RentalTariff => ({
  tipoVehiculo: 'SUV', tamano: 'L', precioDiario: 36000, seguro: 1500, extra: 1000, entrega: 0, devolucion: 0,
});

export const phase2Detail = (patch: Partial<RentalBookingDetails> = {}): RentalBookingDetails => ({
  nombre: 'Cliente guardado', rut: '12345', email: 'cliente@example.com', telefono: '12345',
  lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 40000, notas: '',
  patente: 'ABCD12', vehiculo: 'Toyota Corolla', tipoVehiculo: 'SEDAN', tamano: null,
  categoriaRentacar: 'sedan', categoriaRentacarNombre: 'SEDAN guardado',
  tarifaId: 'sedan-plan', tarifaNombre: 'Plan Sedán guardado', dias: 3,
  cargos: { seguro: 9000 }, cargoNombres: { seguro: 'Cobertura completa guardada' }, adicionales: [],
  seguro: { id: 'full', nombre: 'Cobertura completa guardada', descripcion: 'Daños y robo según póliza guardada.', cobro: 'diario', precioUnitario: 3000, total: 9000, incluido: false, deducible: '10 UF' },
  configurationRevision: 1, total: 129000, ...patch,
});

export const phase2ContractFields = (): RentalContractFields => ({
  nombre: 'Cliente guardado', rut: '12345', email: 'cliente@example.com', telefono: '12345', domicilio: 'Domicilio guardado',
  conductor: { nombre: 'Cliente guardado', licencia: '12345', clase: 'B', vencimiento: '' }, conductoresAdicionales: [],
  kilometrajeSalida: 1000, combustibleSalida: 'Lleno', montoGarantia: null, ultimosCuatro: '', autorizacion: '', notas: '', condiciones: '',
});
