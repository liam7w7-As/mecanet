import { describe, expect, it } from 'vitest';
import { calculateRentalCharges, createDefaultRentalConfiguration, rentalConfigurationSchema, rentalRateCardSchema } from '../../schemas/rental-configuration.schema.js';
import { findRentalRateCard, getRentalDailyPrice, resolveRentalTariff } from '../rental-pricing.js';
const card = (patch = {}) => rentalRateCardSchema.parse({
    id: 'sedan-plan', nombre: 'Sedán estándar', categoriaRentacar: 'sedan', precioDiario: 40000, ...patch,
});
const insurance = (patch = {}) => ({
    id: 'basico', nombre: 'Seguro básico', descripcion: 'Condiciones de prueba', activo: true, precio: 5000, cobro: 'diario', ...patch,
});
const configuration = () => ({ ...createDefaultRentalConfiguration(), tarifas: [card()], seguros: [insurance()] });
const tariff = (config = configuration()) => resolveRentalTariff(config, null, 'sedan');
const selection = { cargos: [], seguroId: 'basico' };
describe('Category rate plans', () => {
    it('prices a classified vehicle without an individual tariff and exposes its source', () => {
        expect(tariff()).toMatchObject({ categoriaRentacar: 'sedan', categoriaRentacarNombre: 'SEDAN', tarifaId: 'sedan-plan', precioDiario: 40000, tarifaModo: 'auto' });
        expect(resolveRentalTariff(configuration(), null, null)).toBeNull();
    });
    it('gives category matching precedence over legacy type and size', () => {
        const cards = [card({ id: 'legacy', categoriaRentacar: null, tipoVehiculo: 'SUV', tamano: 'L', prioridad: 999 }), card({ prioridad: 0 })];
        expect(findRentalRateCard(cards, { categoriaRentacar: 'sedan', tipoVehiculo: 'SUV', tamano: 'L' })?.id).toBe('sedan-plan');
        expect(findRentalRateCard([card()], { categoriaRentacar: 'van', tipoVehiculo: 'SEDAN', tamano: null })).toBeNull();
    });
    it('calculates base times factor on the server contract, rounding once to CLP', () => {
        const config = configuration();
        config.tarifas = [card({ modoPrecio: 'factor', precioBase: 29999, factor: 1.15, precioDiario: 1 })];
        expect(tariff(config).precioDiario).toBe(34499);
        expect(rentalConfigurationSchema.safeParse(config).success).toBe(true);
    });
    it('uses whole-duration bracket prices and falls back to the regular daily amount', () => {
        const config = configuration();
        config.tarifas[0].tramos = [
            { desdeDias: 3, hastaDias: 7, precioDiario: 35000 }, { desdeDias: 8, hastaDias: null, precioDiario: 30000 },
        ];
        const rate = tariff(config);
        expect([1, 3, 7, 8, 25].map((days) => getRentalDailyPrice(rate, days))).toEqual([40000, 35000, 35000, 30000, 30000]);
        expect(() => getRentalDailyPrice(rate, 0)).toThrow();
    });
    it.each([
        [{ desdeDias: 4, hastaDias: 2, precioDiario: 10 }],
        [{ desdeDias: 1, hastaDias: 3, precioDiario: 10 }, { desdeDias: 3, hastaDias: 7, precioDiario: 20 }],
        [{ desdeDias: 1, hastaDias: null, precioDiario: 10 }, { desdeDias: 8, hastaDias: null, precioDiario: 20 }],
    ])('rejects reversed or overlapping duration tiers', (...tiers) => {
        const config = configuration();
        config.tarifas[0].tramos = tiers;
        expect(rentalConfigurationSchema.safeParse(config).success).toBe(false);
    });
    it('keeps a vehicle exception fixed across durations without inheriting tier overrides', () => {
        const config = configuration();
        config.tarifas[0].tramos = [{ desdeDias: 1, hastaDias: null, precioDiario: 30000 }];
        const rate = resolveRentalTariff(config, { version: 2, tipoVehiculo: 'SEDAN', tarifaId: 'sedan-plan', precioDiario: 45000 }, 'sedan');
        expect(rate.precioDiario).toBe(45000);
        expect(getRentalDailyPrice(rate, 10)).toBe(45000);
    });
    it('rejects a plan explicitly assigned to another category or an inactive category plan', () => {
        const config = configuration();
        expect(resolveRentalTariff(config, { version: 2, tipoVehiculo: 'VAN', tarifaId: 'sedan-plan' }, 'van')).toBeNull();
        config.tarifas[0].activa = false;
        expect(tariff(config)).toBeNull();
    });
    it('rejects invalid factors and undefined category references', () => {
        const config = configuration();
        config.tarifas[0].modoPrecio = 'factor';
        expect(rentalConfigurationSchema.safeParse(config).success).toBe(false);
        config.tarifas = [card({ categoriaRentacar: 'desconocida' })];
        expect(rentalConfigurationSchema.safeParse(config).success).toBe(false);
    });
});
describe('One configurable insurance per operation', () => {
    it('charges per day or once, honoring a category-specific zero price', () => {
        const config = configuration();
        expect(calculateRentalCharges(config, tariff(config), 3, selection).total).toBe(15000);
        config.seguros[0].cobro = 'unico';
        expect(calculateRentalCharges(config, tariff(config), 3, selection).total).toBe(5000);
        config.seguros[0].preciosPorCategoria = { sedan: 0 };
        expect(calculateRentalCharges(config, tariff(config), 3, selection).seguro).toMatchObject({ total: 0, precioUnitario: 0, incluido: false });
    });
    it('automatically snapshots the specific included insurance at no extra cost', () => {
        const config = configuration();
        config.tarifas[0].seguroIncluidoId = 'basico';
        config.tarifas[0].seguroObligatorio = true;
        expect(calculateRentalCharges(config, tariff(config), 4, { cargos: [] })).toMatchObject({
            total: 0, cargos: { seguro: 0 }, cargoNombres: { seguro: 'Seguro básico' }, seguro: { id: 'basico', incluido: true, precioUnitario: 5000, total: 0 },
        });
    });
    it('requires an eligible active selection when insurance is mandatory', () => {
        const config = configuration();
        config.tarifas[0].seguroObligatorio = true;
        expect(() => calculateRentalCharges(config, tariff(config), 1, { cargos: [], seguroId: null })).toThrow(/obligatorio/);
        config.seguros[0].activo = false;
        expect(() => calculateRentalCharges(config, tariff(config), 1, selection)).toThrow(/disponible/);
        config.seguros[0].activo = true;
        config.seguros[0].categorias = ['van'];
        expect(() => calculateRentalCharges(config, tariff(config), 1, selection)).toThrow(/categoría/);
    });
    it('rejects duplicate legacy and extra insurance charges', () => {
        const config = configuration();
        config.conceptos.push({ id: 'otro-seguro', nombre: 'Otro seguro', categoria: 'seguro', cobro: 'diario', precio: 1, activo: true });
        expect(() => calculateRentalCharges(config, tariff(config), 1, { ...selection, cargos: ['seguro'] })).toThrow(/solo tipo/);
        expect(() => calculateRentalCharges(config, tariff(config), 1, { ...selection, extras: [{ conceptoId: 'otro-seguro', cantidad: 1 }] })).toThrow(/desplegable/);
        expect(() => calculateRentalCharges(config, tariff(config), 1, { cargos: ['seguro'] })).toThrow(/tipo de seguro/);
    });
    it('preserves existing monetary and descriptive snapshots after catalog edits', () => {
        const config = configuration();
        config.seguros[0].deducible = 'Según condiciones de prueba';
        const saved = calculateRentalCharges(config, tariff(config), 2, selection);
        config.seguros[0].precio = 99999;
        config.seguros[0].nombre = 'Nuevo';
        config.seguros[0].activo = false;
        expect(saved.seguro).toEqual({ id: 'basico', nombre: 'Seguro básico', descripcion: 'Condiciones de prueba', cobro: 'diario', precioUnitario: 5000, total: 10000, incluido: false, deducible: 'Según condiciones de prueba' });
    });
    it('keeps legacy fee calculation when the new insurance catalog is empty', () => {
        const config = createDefaultRentalConfiguration();
        const rate = { tipoVehiculo: 'Sedán', precioDiario: 40000, seguro: 5000, extra: 0, entrega: 0, devolucion: 0 };
        expect(calculateRentalCharges(config, rate, 3, { cargos: ['seguro'] })).toMatchObject({ cargos: { seguro: 5000 }, total: 5000 });
    });
    it('validates names, references and the included insurance category', () => {
        const config = configuration();
        config.seguros.push(insurance({ id: 'dup', nombre: '  SEGÚRO BÁSICO ' }));
        expect(rentalConfigurationSchema.safeParse(config).success).toBe(false);
        config.seguros = [insurance({ categorias: ['van'] })];
        config.tarifas[0].seguroIncluidoId = 'basico';
        expect(rentalConfigurationSchema.safeParse(config).success).toBe(false);
    });
});
