import { describe, expect, it } from 'vitest';
import { calculateRentalCharges, createDefaultRentalConfiguration, rentalConfigurationSchema } from '../../schemas/rental-configuration.schema.js';
import { findRentalRateCard, parseRentalVehicleRate, resolveRentalTariff } from '../rental-pricing.js';
const card = (overrides) => ({
    id: 'tarifa-base', nombre: 'Base', descripcion: '', activa: true, prioridad: 100,
    tipoVehiculo: '', tamano: null, precioDiario: 40000, conceptos: {}, incluidos: [], ...overrides,
});
const assignment = (overrides) => ({
    version: 2, tipoVehiculo: 'SUV', tamano: 'L', tarifaId: null, precioDiario: null, conceptos: {}, nota: '', ...overrides,
});
const configuration = (cards) => {
    const base = createDefaultRentalConfiguration();
    base.tarifas = cards;
    return base;
};
describe('Configurable central rental rates', () => {
    it('parses legacy configurations without rate cards and fills the catalog default', () => {
        const { tarifas: _tarifas, ...legacy } = createDefaultRentalConfiguration();
        expect(createDefaultRentalConfiguration().tarifas).toEqual([]);
        const parsed = rentalConfigurationSchema.parse(legacy);
        expect(parsed.tarifas).toEqual([]);
        expect(findRentalRateCard(parsed.tarifas, { tipoVehiculo: 'SUV', tamano: 'L' })).toBeNull();
    });
    it('picks the most specific card and uses priority then order for ties', () => {
        const cards = [
            card({ id: 'fallback', nombre: 'Fallback' }),
            card({ id: 'size', nombre: 'Tamaño L', tamano: 'L', precioDiario: 50000 }),
            card({ id: 'type', nombre: 'SUV', tipoVehiculo: 'SUV', precioDiario: 60000 }),
            card({ id: 'both', nombre: 'SUV L', tipoVehiculo: 'SUV', tamano: 'L', precioDiario: 70000, prioridad: 1 }),
        ];
        expect(findRentalRateCard(cards, { tipoVehiculo: 'SUV', tamano: 'L' })?.id).toBe('both');
        expect(findRentalRateCard(cards, { tipoVehiculo: 'SUV', tamano: 'M' })?.id).toBe('type');
        expect(findRentalRateCard(cards, { tipoVehiculo: 'Sedán', tamano: 'L' })?.id).toBe('size');
        expect(findRentalRateCard(cards, { tipoVehiculo: 'Sedán', tamano: 'S' })?.id).toBe('fallback');
        const tie = [card({ id: 'first', nombre: 'Primera', tipoVehiculo: 'SUV', tamano: 'L' }),
            card({ id: 'second', nombre: 'Segunda', tipoVehiculo: 'SUV', tamano: 'L', prioridad: 200 })];
        expect(findRentalRateCard(tie, { tipoVehiculo: 'SUV', tamano: 'L' })?.id).toBe('second');
        expect(findRentalRateCard(tie.reverse(), { tipoVehiculo: 'SUV', tamano: 'L' })?.id).toBe('second');
    });
    it('ignores inactive cards for automatic assignment but keeps an explicit selection', () => {
        const cards = [card({ id: 'inactive', nombre: 'Inactiva', activa: false, tipoVehiculo: 'SUV', tamano: 'L' })];
        expect(findRentalRateCard(cards, { tipoVehiculo: 'SUV', tamano: 'L' })).toBeNull();
        const resolved = resolveRentalTariff(configuration(cards), assignment({ tarifaId: 'inactive' }));
        expect(resolved).toMatchObject({ tarifaId: 'inactive', tarifaNombre: 'Inactiva', tarifaModo: 'fija', precioDiario: 40000 });
    });
    it('resolves a central card with per-vehicle price and concept exceptions', () => {
        const cards = [card({
                id: 'suv-l', nombre: 'SUV L', tipoVehiculo: 'SUV', tamano: 'L', precioDiario: 70000,
                conceptos: { seguro: 12000, silla: 3000 }, incluidos: ['entrega'],
            })];
        const resolved = resolveRentalTariff(configuration(cards), assignment({
            precioDiario: 65000, conceptos: { silla: 5000 }, tarifaId: 'suv-l', nota: 'Excepción comercial',
        }));
        expect(resolved).toMatchObject({
            tarifaId: 'suv-l', tarifaNombre: 'SUV L', tarifaNota: 'Excepción comercial', tarifaModo: 'fija', precioDiario: 65000,
            seguro: 12000, entrega: 0, extra: 0, incluidos: ['entrega'],
            esExcepcion: true, precioDiarioExcepcion: true, conceptosExcepcion: ['silla'],
        });
        expect(resolved?.conceptos).toMatchObject({ seguro: 12000, silla: 5000 });
        expect(resolved?.conceptos).not.toHaveProperty('entrega');
    });
    it('resolves automatic groups and lets an exception work without a matching card', () => {
        const cards = [card({ id: 'suv', nombre: 'SUV', tipoVehiculo: 'SUV', tamano: 'L', precioDiario: 80000 })];
        const automatic = resolveRentalTariff(configuration(cards), assignment({ tarifaId: null }));
        expect(automatic).toMatchObject({ tarifaId: 'suv', tarifaNombre: 'SUV', tarifaModo: 'auto', precioDiario: 80000, esExcepcion: false });
        const exception = resolveRentalTariff(configuration([]), assignment({ precioDiario: 90000 }));
        expect(exception).toMatchObject({ tarifaId: null, tarifaNombre: null, tarifaModo: 'propia', precioDiario: 90000, esExcepcion: true });
        expect(resolveRentalTariff(configuration([]), assignment({}))).toBeNull();
    });
    it('keeps legacy per-vehicle tariffs and honors included concepts when charging', () => {
        const tariff = {
            tipoVehiculo: 'Pickup', tamano: 'M', precioDiario: 50000,
            seguro: 6000, extra: 1500, entrega: 8000, devolucion: 7000,
            conceptos: { silla: 4500 }, incluidos: ['seguro'],
        };
        expect(parseRentalVehicleRate(tariff)).toEqual(tariff);
        const resolved = resolveRentalTariff(null, tariff);
        expect(resolved).toMatchObject({ tarifaModo: 'propia', incluidos: ['seguro'], esExcepcion: false });
        const config = createDefaultRentalConfiguration();
        config.conceptos.push({ id: 'silla', nombre: 'Silla', categoria: 'extra', cobro: 'unico', precio: 4000, activo: true });
        const charges = calculateRentalCharges(config, resolved, 2, { cargos: ['seguro', 'entrega'] });
        expect(charges.cargos).toMatchObject({ seguro: 0, entrega: 8000 });
        expect(charges.total).toBe(8000);
        expect(parseRentalVehicleRate(assignment({ tarifaId: 'suv-l' }))).toMatchObject({ version: 2, tarifaId: 'suv-l' });
        expect(parseRentalVehicleRate({ nope: true })).toBeNull();
    });
});
