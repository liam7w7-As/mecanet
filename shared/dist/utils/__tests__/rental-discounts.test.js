import { describe, expect, it } from 'vitest';
import { createDefaultRentalConfiguration, rentalConfigurationSchema, rentalRateCardSchema } from '../../schemas/rental-configuration.schema.js';
import { rentalDiscountSchema } from '../../schemas/rental-discount.schema.js';
import { calculateRentalRent } from '../rental-duration.js';
import { calculateRentalDiscount, getRentalDailyPrice, getRentalDiscountSuggestion, resolveRentalTariff, withRentalTax } from '../rental-pricing.js';
const configuration = () => ({ ...createDefaultRentalConfiguration(), tarifas: [rentalRateCardSchema.parse({
            id: 'sedan', nombre: 'Sedán', categoriaRentacar: 'sedan', precioDiario: 50000, precioSemanal: 200000,
            descuentos: [{ desdeDias: 7, hastaDias: 14, tipo: 'porcentaje', valor: 10 }, { desdeDias: 15, hastaDias: null, tipo: 'monto', valor: 20000 }],
        })] });
const rate = () => resolveRentalTariff(configuration(), null, 'sedan');
describe('Daily rent with manually applied discounts', () => {
    it('exposes duration suggestions without affecting daily price or total', () => {
        const tariff = rate();
        expect(getRentalDiscountSuggestion(tariff, 6)).toBeNull();
        expect(getRentalDiscountSuggestion(tariff, 7)).toEqual({ tipo: 'porcentaje', valor: 10 });
        expect(getRentalDiscountSuggestion(tariff, 14)).toEqual({ tipo: 'porcentaje', valor: 10 });
        expect(getRentalDiscountSuggestion(tariff, 15)).toEqual({ tipo: 'monto', valor: 20000 });
        expect(getRentalDailyPrice(tariff, 10)).toBe(50000);
        expect(calculateRentalRent({ days: 10, dailyPrice: tariff.precioDiario, weeklyPrice: tariff.precioSemanal }).subtotal).toBe(500000);
        expect(calculateRentalDiscount(500000)).toBe(0);
    });
    it('applies the manually chosen amount once, before IVA and excluding extras', () => {
        const rent = 500000;
        const extras = 30000;
        const discount = calculateRentalDiscount(rent, { tipo: 'porcentaje', valor: 10 });
        expect(withRentalTax({ total: rent - discount + extras }).impuestos)
            .toEqual({ neto: 480000, iva: 91200, total: 571200 });
        expect(calculateRentalDiscount(rent, { tipo: 'monto', valor: 60000 })).toBe(60000);
        expect(calculateRentalDiscount(rent, null)).toBe(0);
        expect(calculateRentalDiscount(999, { tipo: 'porcentaje', valor: 12.5 })).toBe(125);
    });
    it('reuses a stored discount snapshot without trusting its cached amount', () => {
        const stored = { tipo: 'porcentaje', valor: 10, monto: 1 };
        expect(calculateRentalDiscount(100000, stored)).toBe(10000);
    });
    it.each([
        { tipo: 'porcentaje', valor: 101 }, { tipo: 'porcentaje', valor: -1 },
        { tipo: 'porcentaje', valor: 1.111 }, { tipo: 'monto', valor: 0.5 },
        { tipo: 'monto', valor: Infinity },
    ])('rejects an invalid discount %j', (input) => {
        expect(rentalDiscountSchema.safeParse(input).success).toBe(false);
    });
    it('permits a full rent discount but never consumes the extras or creates a negative rent', () => {
        expect(calculateRentalDiscount(10000, { tipo: 'porcentaje', valor: 100 })).toBe(10000);
        expect(() => calculateRentalDiscount(10000, { tipo: 'monto', valor: 10001 })).toThrow(/subtotal/);
    });
    it('converts legacy tiers into suggestions with an explicit empty table disabling them', () => {
        const tariff = { ...rate(), descuentos: undefined, tramos: [{ desdeDias: 7, hastaDias: null, precioDiario: 45000 }] };
        expect(getRentalDiscountSuggestion(tariff, 10)).toEqual({ tipo: 'monto', valor: 50000 });
        expect(getRentalDailyPrice(tariff, 10)).toBe(50000);
        expect(getRentalDiscountSuggestion({ ...tariff, descuentos: [] }, 10)).toBeNull();
    });
    it('validates discount rules and rejects reversed, overlapping or ambiguous day ranges', () => {
        const config = configuration();
        expect(rentalConfigurationSchema.safeParse(config).success).toBe(true);
        config.tarifas[0].descuentos[0].hastaDias = 15;
        expect(rentalConfigurationSchema.safeParse(config).success).toBe(false);
        config.tarifas[0].descuentos = [{ desdeDias: 7, hastaDias: 3, tipo: 'porcentaje', valor: 10 }];
        expect(rentalConfigurationSchema.safeParse(config).success).toBe(false);
    });
});
