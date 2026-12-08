import { describe, expect, it, vi } from 'vitest';

import { phase2ContractFields, phase2Detail } from './rental-phase2.fixtures.js';
import { buildRentalActPdf } from '../rental-act-pdf.service.js';
import { buildRentalContractPdf } from '../rental-contract-pdf.service.js';

import type { RentalContractDetail, RentalReservation } from '@unithor/shared';

const state = vi.hoisted(() => ({ getAct: vi.fn(), contractImports: vi.fn(), actImports: vi.fn() }));
vi.mock('../../models/RentalContract.js', () => {
  state.contractImports(); return { RentalContract: { findByPk: vi.fn().mockResolvedValue(null) } };
});
vi.mock('../../models/RentalAct.js', () => {
  state.actImports(); return { RentalAct: { findOne: vi.fn().mockResolvedValue(null) } };
});
vi.mock('../../models/Rental.js', () => { throw new Error('Confirmed PDFs must not initialize the live booking'); });
vi.mock('../file-storage.service.js', () => { throw new Error('Unsigned PDFs must not initialize file storage'); });
vi.mock('../rental-act.service.js', () => ({ getRentalAct: state.getAct }));
vi.mock('../reports/report-branding.js', () => ({ getReportBranding: async () => ({
  companyName: 'Unithor QA', legalName: 'Unithor QA', rut: '', address: '', contact: '', logoPng: null,
}) }));

const reservation: RentalReservation = {
  id: 73, codigo: 'RAC-27-73', fleetVehicleId: 7, estado: 'pendiente', detalle: phase2Detail(),
  retiroAt: '2027-01-10T12:00:00Z', devolucionAt: '2027-01-13T12:00:00Z',
  entregadoAt: null, devueltoAt: null, cierreDevolucion: null, deposito: null, depositoConfirmadoAt: null,
  depositoRechazado: null, createdAt: '2027-01-08T12:00:00Z',
};

describe('PDF imports remain isolated from new signing dependencies', () => {
  it('does not initialize signing models while importing the builders', () => {
    expect(state.contractImports).not.toHaveBeenCalled(); expect(state.actImports).not.toHaveBeenCalled();
    expect(typeof buildRentalContractPdf).toBe('function'); expect(typeof buildRentalActPdf).toBe('function');
  });
  it.each([false, true])('builds an unsigned contract with optional signing properties present (%s)', async (modern) => {
    const contract: RentalContractDetail = {
      reserva: reservation, campos: phase2ContractFields(), revision: 1, updatedAt: null, documentos: [], maxFileSizeMb: 8,
      ...(modern ? { estado: 'borrador', firma: null, signedSnapshot: null } : {}),
    };
    const result = await buildRentalContractPdf(contract);
    expect(result.content.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('builds a legacy confirmed act exclusively from its recorded snapshot', async () => {
    state.getAct.mockResolvedValue({
      reservationId: 73, stage: 'entrega', revision: 1, estado: 'confirmada',
      campos: { fecha: reservation.retiroAt, kilometraje: 1000, combustible: 'Lleno', estadoGeneral: '', observaciones: '', entregadoPor: 'Operador', recibidoPor: 'Cliente', extras: [] },
      expectedPhotoSlots: [], fotos: [], confirmedAt: reservation.retiroAt,
      snapshot: {
        codigo: reservation.codigo, patente: 'ABCD12', vehiculo: 'Toyota Corolla', cliente: 'Cliente guardado', rut: '', email: '', telefono: '',
        retiroAt: reservation.retiroAt, devolucionAt: reservation.devolucionAt, precioDiario: 40000, total: 129000, recargo: 0, totalFinal: 129000,
      },
    });
    const result = await buildRentalActPdf(73, 'entrega');
    expect(result.content.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
