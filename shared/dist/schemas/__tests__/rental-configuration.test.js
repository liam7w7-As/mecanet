import { describe, expect, it } from 'vitest';
import { calculateRentalRent } from '../../utils/rental-duration.js';
import { calculateRentalCharges, createDefaultRentalConfiguration, getRentalBusinessSchedule, rentalConfigurationSchema, rentalResourceInputSchema, resolveRentalLocationId, updateRentalConfigurationSchema, } from '../rental-configuration.schema.js';
import { createRentalReservationSchema, rentalTariffSchema } from '../rental.schema.js';
const tariff = { tipoVehiculo: 'Pickup', precioDiario: 50000, seguro: 6000, extra: 1500, entrega: 8000, devolucion: 7000 };
const chair = { id: 'silla_bebe', nombre: 'Silla de bebé', categoria: 'extra', cobro: 'diario', precio: 2000, activo: true };
describe('Configurable rental charges and immutable price breakdowns', () => {
    it('resolves legacy location names only when active and unambiguous, preserving explicit IDs', () => {
        const configuration = createDefaultRentalConfiguration();
        expect(resolveRentalLocationId(configuration, null, '  CENTRAL  ')).toBe('central');
        expect(resolveRentalLocationId(configuration, 'deleted-id', 'Central')).toBe('deleted-id');
        expect(resolveRentalLocationId(configuration, null, 'Dirección desconocida')).toBeNull();
        configuration.lugares.push({ ...configuration.lugares[0], id: 'central-2' });
        expect(resolveRentalLocationId(configuration, null, 'Central')).toBeNull();
        configuration.lugares[1].activo = false;
        expect(resolveRentalLocationId(configuration, null, 'Central')).toBe('central');
    });
    it('retains the four legacy fees and their existing one-time amounts', () => {
        const result = calculateRentalCharges(createDefaultRentalConfiguration(), tariff, 3, { cargos: ['seguro', 'entrega'] });
        expect(result).toMatchObject({ cargos: { seguro: 6000, entrega: 8000 }, adicionales: [], total: 14000 });
        expect(result.cargoNombres.seguro).toBe('Seguro');
        expect(rentalTariffSchema.parse(tariff)).toEqual(tariff);
    });
    it('combines quantities, per-day and one-time extras with vehicle overrides', () => {
        const configuration = createDefaultRentalConfiguration();
        configuration.conceptos.push({ ...chair }, { ...chair, id: 'llanta', nombre: 'Llanta auxiliar', cobro: 'unico', precio: 4500 });
        const result = calculateRentalCharges(configuration, { ...tariff, conceptos: { silla_bebe: 2500 } }, 3, {
            cargos: ['seguro'], extras: [{ conceptoId: 'silla_bebe', cantidad: 2 }, { conceptoId: 'llanta', cantidad: 1 }],
        });
        expect(result.total).toBe(25500);
        expect(result.adicionales).toEqual([
            { conceptoId: 'silla_bebe', nombre: 'Silla de bebé', categoria: 'extra', cobro: 'diario', precioUnitario: 2500, cantidad: 2, total: 15000 },
            { conceptoId: 'llanta', nombre: 'Llanta auxiliar', categoria: 'extra', cobro: 'unico', precioUnitario: 4500, cantidad: 1, total: 4500 },
        ]);
        configuration.conceptos.find((entry) => entry.id === chair.id).nombre = 'Nuevo nombre';
        configuration.conceptos.find((entry) => entry.id === chair.id).precio = 99999;
        expect(result.adicionales[0].nombre).toBe('Silla de bebé');
        expect(result.adicionales[0].total).toBe(15000);
    });
    it('prices delivery and collection independently by selected location', () => {
        const configuration = createDefaultRentalConfiguration();
        configuration.lugares.push({ id: 'aeropuerto', nombre: 'Aeropuerto', activo: true, entrega: 12000, devolucion: 15000 });
        const result = calculateRentalCharges(configuration, tariff, 2, {
            cargos: ['entrega', 'devolucion'], lugarRetiroId: 'aeropuerto', lugarDevolucionId: 'central',
        });
        expect(result.cargos).toEqual({ entrega: 12000, devolucion: 0 });
        expect(result.total).toBe(12000);
    });
    it.each([true, false])('replaces both normal prices once, even for included services (included: %s)', (included) => {
        const configuration = createDefaultRentalConfiguration();
        Object.assign(configuration.lugares[0], { entrega: 9000, devolucion: 11000, entregaFueraHorario: 7000, devolucionFueraHorario: 19000 });
        const rate = { ...tariff, incluidos: included ? ['entrega', 'devolucion'] : [] };
        const result = calculateRentalCharges(configuration, rate, 3, {
            cargos: ['entrega'], lugarRetiroId: 'central', lugarDevolucionId: 'central',
            horarioRetiro: 'fueraHorario', horarioDevolucion: 'fueraHorario',
        });
        expect(result.cargos).toEqual({ entrega: 7000, devolucion: 19000 });
        expect(result.total).toBe(26000);
        expect(result.cargosDetalle).toHaveLength(2);
        for (const line of result.cargosDetalle) {
            expect(line.incluido).toBeFalsy();
            expect(line.precioUnitario).toBe(line.total);
            expect(line.precioReferencia).toBeUndefined();
        }
    });
    it('falls back to normal inclusion only when a special price is missing, respecting an explicit zero', () => {
        const configuration = createDefaultRentalConfiguration();
        Object.assign(configuration.lugares[0], { entrega: 9000, devolucion: 11000, entregaFueraHorario: null, devolucionFueraHorario: 0 });
        const selection = { cargos: ['entrega', 'devolucion'], lugarRetiroId: 'central', lugarDevolucionId: 'central',
            horarioRetiro: 'fueraHorario', horarioDevolucion: 'fueraHorario' };
        const result = calculateRentalCharges(configuration, { ...tariff, incluidos: ['entrega', 'devolucion'] }, 1, selection);
        expect(result.cargosDetalle).toMatchObject([
            { incluido: true, precioReferencia: 9000, total: 0 },
            { incluido: false, precioUnitario: 0, total: 0 },
        ]);
        expect(calculateRentalCharges(configuration, tariff, 1, selection).cargos).toEqual({ entrega: 9000, devolucion: 0 });
    });
    it('prioritizes Chilean holidays over closing hours and never borrows the after-hours amount', () => {
        const config = createDefaultRentalConfiguration();
        config.horario = { dias: { martes: { desde: '09:00', hasta: '18:00' } }, feriados: ['2026-12-16'] };
        const schedule = (instant) => getRentalBusinessSchedule(config.horario, new Date(instant));
        expect(schedule('2026-12-15T20:59:00Z')).toBe('normal');
        expect(schedule('2026-12-15T21:00:00Z')).toBe('fueraHorario');
        const holiday = schedule('2026-12-17T00:15:00Z');
        expect(holiday).toBe('feriado');
        Object.assign(config.lugares[0], { entrega: 3000, entregaFueraHorario: 10000, devolucionFueraHorario: 17000, devolucionFeriado: 24000 });
        expect(calculateRentalCharges(config, { ...tariff, incluidos: ['entrega', 'devolucion'] }, 2, {
            cargos: [], lugarRetiroId: 'central', lugarDevolucionId: 'central', horarioRetiro: holiday, horarioDevolucion: holiday,
        }).cargos).toEqual({ entrega: 0, devolucion: 24000 });
    });
    it('charges only daily prices even when historical weekly or monthly packages exist', () => {
        const prices = { dailyPrice: 40_000, weeklyPrice: 200_000, monthlyUf: 40 };
        expect(calculateRentalRent({ ...prices, days: 7 }).subtotal).toBe(280_000);
        expect(calculateRentalRent({ ...prices, days: 45, uf: { fecha: '2026-12-10', valor: 41_509.95 } }))
            .toMatchObject({ meses: 0, semanas: 0, dias: 45, subtotal: 1_800_000 });
        expect(calculateRentalRent({ ...prices, days: 30 }).subtotal).toBe(1_200_000);
        expect(calculateRentalRent({ ...prices, days: 45, useBlocks: false }).subtotal).toBe(1_800_000);
    });
    it('prices daily extras and selected pickup and return schedules without charging included extras', () => {
        const configuration = createDefaultRentalConfiguration();
        configuration.conceptos.push({ ...chair, precioSemanal: 10_000, precioMensualUF: 1.25 });
        Object.assign(configuration.lugares[0], { entregaFueraHorario: 30_000, devolucionFeriado: 40_000 });
        const selection = {
            cargos: ['entrega', 'devolucion'], extras: [{ conceptoId: chair.id, cantidad: 2 }],
            lugarRetiroId: 'central', lugarDevolucionId: 'central', horarioRetiro: 'fueraHorario', horarioDevolucion: 'feriado',
        };
        const result = calculateRentalCharges(configuration, tariff, 38, selection, { fecha: '2026-12-10', valor: 40_000 });
        expect(result).toMatchObject({ cargos: { entrega: 30_000, devolucion: 40_000 }, adicionales: [{ total: 152_000 }] });
        expect(calculateRentalCharges(configuration, { ...tariff, incluidos: [chair.id] }, 38, selection).total).toBe(70_000);
    });
    it.each(['unknown', 'inactive', 'duplicate', 'legacy-duplicate'])('rejects invalid extra selection: %s', (scenario) => {
        const configuration = createDefaultRentalConfiguration();
        configuration.conceptos.push({ ...chair, activo: scenario !== 'inactive' });
        const extras = scenario === 'unknown' ? [{ conceptoId: 'inexistente', cantidad: 1 }] : scenario === 'legacy-duplicate'
            ? [{ conceptoId: 'seguro', cantidad: 1 }] : [{ conceptoId: chair.id, cantidad: 1 }, ...(scenario === 'duplicate' ? [{ conceptoId: chair.id, cantidad: 1 }] : [])];
        expect(() => calculateRentalCharges(configuration, tariff, 1, { cargos: ['seguro'], extras })).toThrow();
    });
    it('allows zero-priced extras and prevents amount overflow', () => {
        const configuration = createDefaultRentalConfiguration();
        configuration.conceptos.push({ ...chair, precio: 0 });
        expect(calculateRentalCharges(configuration, tariff, 1, { cargos: [], extras: [{ conceptoId: chair.id, cantidad: 1 }] }).total).toBe(0);
        expect(() => calculateRentalCharges(configuration, { ...tariff, seguro: 999999999, entrega: 1 }, 1, { cargos: ['seguro', 'entrega'] })).toThrow();
    });
    it('requires unique concepts, preserves legacy identities and an active place', () => {
        const initial = createDefaultRentalConfiguration();
        expect(rentalConfigurationSchema.parse(initial)).toEqual(initial);
        expect(rentalConfigurationSchema.safeParse({ ...initial, conceptos: [...initial.conceptos, initial.conceptos[0]] }).success).toBe(false);
        expect(rentalConfigurationSchema.safeParse({ ...initial, conceptos: initial.conceptos.filter((entry) => entry.id !== 'seguro') }).success).toBe(false);
        expect(rentalConfigurationSchema.safeParse({ ...initial, lugares: initial.lugares.map((entry) => ({ ...entry, activo: false })) }).success).toBe(false);
        expect(updateRentalConfigurationSchema.safeParse({ expectedRevision: 0, configuration: initial }).success).toBe(false);
    });
    it('persists optional weekly, monthly and schedule prices without changing quotation resolution', () => {
        const configuration = createDefaultRentalConfiguration();
        configuration.conceptos.push({ ...chair, precioSemanal: 12000, precioMensual: 40000 });
        Object.assign(configuration.lugares[0], {
            entregaFueraHorario: 5000, devolucionFueraHorario: 6000, entregaFeriado: 7000, devolucionFeriado: 8000,
        });
        configuration.tarifas.push({
            id: 'tarifa-sedan', nombre: 'SEDAN', descripcion: '', activa: true, prioridad: 100,
            tipoVehiculo: '', tamano: null, categoriaRentacar: 'sedan', modoPrecio: 'fijo',
            precioDiario: 50000, precioSemanal: 250000, precioMensual: 900000, tramos: [],
            seguroIncluidoId: null, seguroObligatorio: false, conceptos: {}, incluidos: [],
        });
        expect(rentalConfigurationSchema.parse(configuration)).toEqual(configuration);
        expect(calculateRentalCharges(configuration, tariff, 3, { cargos: ['seguro'] }).total).toBe(6000);
    });
    it('validates resource sending stages without exposing private client document types', () => {
        expect(rentalResourceInputSchema.parse({ nombre: 'Manual', categoria: 'manual', envios: ['confirmacion', 'entrega'], activo: true })).toMatchObject({ categoria: 'manual' });
        expect(rentalResourceInputSchema.safeParse({ nombre: 'CI', categoria: 'ci', envios: [], activo: true }).success).toBe(false);
        expect(rentalResourceInputSchema.safeParse({ nombre: 'Manual', categoria: 'manual', envios: ['entrega', 'entrega'], activo: true }).success).toBe(false);
    });
    it('rejects duplicate or fractional extra quantities at the API boundary', () => {
        const input = { requestId: crypto.randomUUID(), fleetVehicleId: 1, clientId: null, nombre: 'Cliente', rut: '', email: 'cliente@example.com', telefono: '',
            retiroAt: '2026-12-10T12:00:00.000Z', devolucionAt: '2026-12-11T12:00:00.000Z', lugarRetiro: 'Central', lugarDevolucion: 'Central', precioDiario: 50000, cargos: [], notas: '' };
        expect(createRentalReservationSchema.safeParse({ ...input, extras: [{ conceptoId: chair.id, cantidad: 1.5 }] }).success).toBe(false);
        expect(createRentalReservationSchema.safeParse({ ...input, extras: [{ conceptoId: chair.id, cantidad: 1 }, { conceptoId: chair.id, cantidad: 1 }] }).success).toBe(false);
    });
});
