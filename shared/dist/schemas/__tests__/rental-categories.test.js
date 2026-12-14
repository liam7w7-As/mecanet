import { describe, expect, it } from 'vitest';
import { createFleetVehicleSchema, fleetVehicleQuerySchema, updateFleetVehicleSchema } from '../fleet-vehicle.schema.js';
import { createDefaultRentalConfiguration, rentalConfigurationSchema } from '../rental-configuration.schema.js';
describe('Configurable rental category contracts', () => {
    it('supplies independent editable defaults for legacy configurations', () => {
        const initial = createDefaultRentalConfiguration();
        expect(initial.categorias.map((entry) => entry.nombre)).toEqual([
            'SEDAN', 'HATCHBACK', 'PICKUP 2.4', 'PICKUP 2.8', 'SUV M', 'SUV L', 'VAN', 'PICK UP MAXUS',
        ]);
        const { categorias: _categories, ...legacy } = initial;
        expect(rentalConfigurationSchema.parse(legacy).categorias).toEqual(initial.categorias);
        initial.categorias[0].nombre = 'Renombrada';
        expect(createDefaultRentalConfiguration().categorias[0].nombre).toBe('SEDAN');
    });
    it('accepts custom categories, ordering and deactivation without a fixed enum', () => {
        const input = createDefaultRentalConfiguration();
        input.categorias.unshift({ id: 'electrico', nombre: '  Eléctrico   XL  ', activo: false });
        expect(rentalConfigurationSchema.parse(input).categorias[0]).toEqual({ id: 'electrico', nombre: 'Eléctrico XL', activo: false });
    });
    it('rejects duplicate identities and ambiguous normalized names', () => {
        const initial = createDefaultRentalConfiguration();
        expect(rentalConfigurationSchema.safeParse({ ...initial, categorias: [...initial.categorias, initial.categorias[0]] }).success).toBe(false);
        expect(rentalConfigurationSchema.safeParse({ ...initial, categorias: [...initial.categorias, { id: 'sedan-2', nombre: ' SEDÁN ', activo: true }] }).success).toBe(false);
    });
    it('allows unclassified historical vehicles, partial edits and clearing explicitly', () => {
        expect(createFleetVehicleSchema.parse({ patente: 'ABCD12' }).categoriaRentacar).toBeUndefined();
        expect(createFleetVehicleSchema.parse({ patente: 'ABCD12', categoriaRentacar: 'pickup-24' }).categoriaRentacar).toBe('pickup-24');
        expect(updateFleetVehicleSchema.parse({ categoriaRentacar: '' })).toEqual({ categoriaRentacar: null });
        expect(updateFleetVehicleSchema.parse({ responsable: 'Encargado' })).not.toHaveProperty('categoriaRentacar');
        expect(fleetVehicleQuerySchema.parse({ categoriaRentacar: 'sin_categoria' }).categoriaRentacar).toBe('sin_categoria');
        expect(updateFleetVehicleSchema.safeParse({ categoriaRentacar: 'PICKUP 2.4' }).success).toBe(false);
    });
});
