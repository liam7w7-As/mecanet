import { describe, expect, it } from 'vitest';
import { createDefaultRentalConfiguration, getRentalGuaranteeSchedules, rentalConfigurationSchema, resolveRentalGuarantee } from '../rental-configuration.schema.js';
describe('Garantías configurables por categoría', () => {
    it('carga los ocho importes del tarifario entregado sin añadirlos al precio del arriendo', () => {
        const configuration = createDefaultRentalConfiguration();
        for (const [id, amount] of Object.entries({ sedan: 400000, hatchback: 400000, 'pickup-24': 1000000,
            'pickup-28': 1200000, 'suv-m': 1000000, 'suv-l': 1200000, van: 800000, 'pickup-maxus': 800000 })) {
            expect(resolveRentalGuarantee(configuration, id)).toMatchObject({ id: 'seguro-a', monto: amount, categoriaRentacar: id });
        }
        expect(configuration.tarifas).toEqual([]);
    });
    it('admite otras categorías, valores editados y tipos asociados a un seguro', () => {
        const configuration = createDefaultRentalConfiguration();
        configuration.categorias.push({ id: 'electrico', nombre: 'Eléctrico', activo: true });
        configuration.seguros.push({ id: 'full', nombre: 'Full', descripcion: '', activo: true, precio: 0, cobro: 'unico' });
        configuration.garantias.push({ id: 'full', nombre: 'Garantía full', seguroId: 'full', activo: true, montosPorCategoria: { sedan: 250000, electrico: 700000 } });
        expect(rentalConfigurationSchema.safeParse(configuration).success).toBe(true);
        expect(resolveRentalGuarantee(configuration, 'sedan', 'full')).toMatchObject({ id: 'full', monto: 250000 });
        expect(resolveRentalGuarantee(configuration, 'sedan', null, 'full')).toBeNull();
        expect(resolveRentalGuarantee(configuration, 'electrico', 'full')).toMatchObject({ monto: 700000 });
        configuration.garantias[1].montosPorCategoria.electrico = 850000;
        expect(resolveRentalGuarantee(configuration, 'electrico', 'full')?.monto).toBe(850000);
    });
    it('no inventa importes para categorías sin monto, desactivadas ni tablas vacías', () => {
        const configuration = createDefaultRentalConfiguration();
        configuration.categorias.push({ id: 'nueva', nombre: 'Nueva', activo: true });
        expect(resolveRentalGuarantee(configuration, 'nueva')).toBeNull();
        configuration.categorias[0].activo = false;
        expect(resolveRentalGuarantee(configuration, 'sedan')).toBeNull();
        configuration.garantias = [];
        expect(getRentalGuaranteeSchedules(configuration)).toEqual([]);
        expect(resolveRentalGuarantee(configuration, 'van')).toBeNull();
    });
    it('reconoce configuraciones antiguas sin introducir categorías ajenas ni compartir los defaults', () => {
        const old = { ...createDefaultRentalConfiguration(), categorias: [{ id: 'van', nombre: 'Van', activo: true }], garantias: undefined };
        expect(getRentalGuaranteeSchedules(old)[0].montosPorCategoria).toEqual({ van: 800000 });
        getRentalGuaranteeSchedules(old)[0].montosPorCategoria.van = 1;
        expect(getRentalGuaranteeSchedules(old)[0].montosPorCategoria.van).toBe(800000);
    });
    it('valida identificadores, montos y referencias de categoría/seguro antes de guardar', () => {
        const configuration = createDefaultRentalConfiguration();
        for (const patch of [
            { montosPorCategoria: { sedan: -1 } }, { montosPorCategoria: { sedan: 1.5 } },
            { montosPorCategoria: { inexistente: 1 } }, { seguroId: 'inexistente' },
        ])
            expect(rentalConfigurationSchema.safeParse({ ...configuration, garantias: [{ ...configuration.garantias[0], ...patch }] }).success).toBe(false);
        expect(rentalConfigurationSchema.safeParse({ ...configuration, garantias: [...configuration.garantias, configuration.garantias[0]] }).success).toBe(false);
    });
});
