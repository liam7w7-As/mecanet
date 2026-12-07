import { describe, expect, it } from 'vitest';
import { createRentalQuotationSchema, rentalQuotationQuerySchema, updateRentalQuotationSchema, convertRentalQuotationSchema } from '../rental-quotation.schema.js';
import { rentalTariffSchema } from '../rental.schema.js';
const input = {
    requestId: '7d684f66-e640-49e4-975b-8ba7b0d3b9d9', fleetVehicleId: 1, clientId: null,
    nombre: 'Cliente', rut: '', email: 'cliente@example.com', telefono: '',
    retiroAt: '2026-12-10T12:00:00.000Z', devolucionAt: '2026-12-12T12:00:00.000Z',
    lugarRetiro: 'Central', lugarDevolucion: 'Aeropuerto', precioDiario: 45000, cargos: ['devolucion'],
    extras: [{ conceptoId: 'silla_bebe', cantidad: 2 }], configurationRevision: 3, notas: '',
};
describe('Contrato del cotizador Rent a Car', () => {
    it('conserva servicios, cantidades y revisión sin aceptar un presupuesto calculado por el cliente', () => {
        const parsed = createRentalQuotationSchema.parse({ ...input, detalle: { total: 1 }, total: 1 });
        expect(parsed).toMatchObject({ extras: [{ conceptoId: 'silla_bebe', cantidad: 2 }], configurationRevision: 3 });
        expect(parsed).not.toHaveProperty('total');
        expect(parsed).not.toHaveProperty('detalle');
        expect(createRentalQuotationSchema.parse({ ...input, tariffRevision: 'a'.repeat(64) }).tariffRevision).toBe('a'.repeat(64));
        expect(createRentalQuotationSchema.safeParse({ ...input, tariffRevision: 'not-a-valid-tariff' }).success).toBe(false);
    });
    it('requiere contacto válido y una devolución posterior al retiro', () => {
        expect(createRentalQuotationSchema.safeParse({ ...input, email: '' }).success).toBe(false);
        expect(createRentalQuotationSchema.safeParse({ ...input, devolucionAt: input.retiroAt }).success).toBe(false);
        expect(createRentalQuotationSchema.safeParse({ ...input, extras: [{ conceptoId: 'silla_bebe', cantidad: -1 }] }).success).toBe(false);
    });
    it('exige revisión al editar o convertir y rechaza importes inyectados al convertir', () => {
        expect(updateRentalQuotationSchema.safeParse({ revision: 1, input }).success).toBe(true);
        expect(updateRentalQuotationSchema.safeParse({ input }).success).toBe(false);
        expect(convertRentalQuotationSchema.safeParse({ revision: 2, total: 1 }).success).toBe(false);
        expect(convertRentalQuotationSchema.safeParse({ revision: 0 }).success).toBe(false);
    });
    it('mantiene los filtros independientes de los estados comerciales y permite tamaño conocido', () => {
        expect(rentalQuotationQuerySchema.parse({ tamano: 'XL', page: '2', estado: 'cotizada' })).toMatchObject({ tamano: 'XL', page: 2 });
        expect(rentalQuotationQuerySchema.safeParse({ estado: 'entregada' }).success).toBe(false);
        expect(rentalQuotationQuerySchema.safeParse({ tamano: 'XXL' }).success).toBe(false);
    });
    it('admite tarifas históricas sin tamaño y tarifas nuevas con tamaño explícito', () => {
        const tariff = { tipoVehiculo: 'SUV', precioDiario: 45000, seguro: 1000, extra: 0, entrega: 5000, devolucion: 5000 };
        expect(rentalTariffSchema.safeParse(tariff).success).toBe(true);
        expect(rentalTariffSchema.parse({ ...tariff, tamano: 'L' }).tamano).toBe('L');
        expect(rentalTariffSchema.safeParse({ ...tariff, tamano: 'XXL' }).success).toBe(false);
    });
});
