import { fireEvent, screen } from '@testing-library/react';

import { useAuthStore } from '../../../stores/auth.store';

import type { Action, RentalContractDetail, RentalReservation } from '@unithor/shared';

export const booking: RentalReservation = {
  id: 14, codigo: 'RAC-26-14', fleetVehicleId: 8, estado: 'pendiente',
  retiroAt: '2026-12-03T12:00:00.000Z', devolucionAt: '2026-12-04T12:00:00.000Z',
  entregadoAt: null, devueltoAt: null, cierreDevolucion: null,
  deposito: null, depositoConfirmadoAt: null, depositoRechazado: null, createdAt: '2026-12-01T12:00:00.000Z',
  detalle: {
    origen: 'contrato_directo', nombre: 'Cliente directo', email: 'directo@example.com', rut: 'Documento 123', telefono: '12345678',
    patente: 'RACQ-01', vehiculo: 'Toyota Hilux', tipoVehiculo: 'Pickup',
    precioDiario: 47000, dias: 2, total: 110000, cargos: {}, lugarRetiro: 'Central', lugarDevolucion: 'Central', notas: '',
  },
};
export const detail: RentalContractDetail = {
  reserva: booking, revision: 1, updatedAt: '2026-12-01T12:00:00.000Z', documentos: [], maxFileSizeMb: 8,
  campos: {
    nombre: booking.detalle.nombre, rut: booking.detalle.rut, email: booking.detalle.email, telefono: booking.detalle.telefono,
    domicilio: 'Domicilio del cliente', conductor: { nombre: booking.detalle.nombre, licencia: '', clase: '', vencimiento: '' },
    conductoresAdicionales: [], kilometrajeSalida: null, combustibleSalida: '', montoGarantia: null,
    ultimosCuatro: '', autorizacion: '', notas: '', condiciones: 'Condiciones de la empresa',
  },
};
export function signInDirect(actions: Action[] = ['read', 'create', 'update', 'export']) {
  useAuthStore.setState({ user: {
    id: 1, nombre: 'Operador', email: 'operador@example.com', role: 'vendedor',
    permissions: actions.map((accion) => ({ modulo: 'rent_a_car', accion })),
  } });
}
export function fillDirectForm() {
  const plate = screen.getByRole('combobox', { name: 'Patente' });
  fireEvent.focus(plate);
  fireEvent.change(plate, { target: { value: 'RACQ01' } });
  fireEvent.blur(plate);
  const values = {
    'Nombre completo': 'Cliente directo', 'RUT / documento': 'Documento 123', 'Correo': 'directo@example.com',
    'Teléfono': '12345678', 'Precio por 24 horas': '47000',
    'Fecha y hora de retiro': '2026-12-10T09:00', 'Fecha y hora de devolución': '2026-12-12T09:00',
  };
  Object.entries(values).forEach(([label, value]) => fireEvent.change(screen.getByLabelText(label), { target: { value } }));
}
