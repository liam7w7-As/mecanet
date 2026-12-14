import { describe, expect, it } from 'vitest';
import { CATALOG_ACC_SUBCATEGORIES, parseCatalogAccSubcategory, } from '../../constants/catalog-subcategories.js';
import { createCatalogItemSchema, updateCatalogItemSchema } from '../catalog-item.schema.js';
import { catalogScanResultSchema, createCatalogItemsBulkSchema, } from '../catalog-scan.schema.js';
describe('ACC subcategories', () => {
    it('parses keys, labels and common aliases ignoring accents and case', () => {
        expect(parseCatalogAccSubcategory('Actualizaciones')).toBe('actualizaciones');
        expect(parseCatalogAccSubcategory('SUB CATEGORÍA')).toBeNull();
        expect(parseCatalogAccSubcategory('Insumos')).toBe('insumos');
        expect(parseCatalogAccSubcategory('consumibles')).toBe('insumos');
        expect(parseCatalogAccSubcategory('Rines')).toBe('aros');
        expect(parseCatalogAccSubcategory('  accesorios  ')).toBe('accesorios');
        expect(parseCatalogAccSubcategory('otro')).toBeNull();
        expect(parseCatalogAccSubcategory(null)).toBeNull();
    });
    it('keeps the subcategory for ACC and rejects an explicit non-ACC classification', () => {
        expect(createCatalogItemSchema.parse({
            division: 'ACC',
            subtipo: 'en_stock',
            subcategoria: 'insumos',
            nombre: 'Filtro de aceite',
            precio: 12000,
        })).toMatchObject({ division: 'ACC', subtipo: 'en_stock', subcategoria: 'insumos' });
        expect(createCatalogItemSchema.safeParse({
            division: 'MEC',
            subtipo: 'estandar',
            subcategoria: 'insumos',
            nombre: 'Alineación',
            precio: 25000,
        }).success).toBe(false);
    });
    it('accepts a subcategory-only PATCH and rejects an explicit non-ACC classification', () => {
        expect(updateCatalogItemSchema.safeParse({ subcategoria: 'aros' }).success).toBe(true);
        expect(updateCatalogItemSchema.safeParse({ division: 'MEC', subcategoria: 'aros' }).success)
            .toBe(false);
    });
    it('exposes exactly the four commercial subcategories', () => {
        expect([...CATALOG_ACC_SUBCATEGORIES]).toEqual([
            'actualizaciones',
            'insumos',
            'accesorios',
            'aros',
        ]);
    });
});
describe('catalog scan schemas', () => {
    const scanItem = {
        nombre: 'Filtro de aceite',
        codigo: 'FO-123',
        descripcion: null,
        precio: 8500,
        cantidad: 4,
        aPedido: false,
        subcategoria: 'insumos',
        unidadMedida: 'unidad',
    };
    it('parses a scan with visible stock and an item on request', () => {
        const parsed = catalogScanResultSchema.parse({
            documento: 'etiqueta',
            proveedorNombre: 'Repuestos del Sur',
            items: [
                scanItem,
                {
                    ...scanItem,
                    nombre: 'Snorkel Hilux',
                    codigo: null,
                    cantidad: null,
                    aPedido: true,
                    subcategoria: 'accesorios',
                },
            ],
            advertencias: ['El precio del snorkel no era legible.'],
        });
        expect(parsed.items).toHaveLength(2);
        expect(parsed.items[0]).toMatchObject({ cantidad: 4, aPedido: false, subcategoria: 'insumos' });
        expect(parsed.items[1]).toMatchObject({ cantidad: null, aPedido: true, subcategoria: 'accesorios' });
    });
    it('rejects unknown subcategories or units from the scanner', () => {
        expect(catalogScanResultSchema.safeParse({
            documento: 'recibo',
            proveedorNombre: null,
            items: [{ ...scanItem, subcategoria: 'frenos' }],
            advertencias: [],
        }).success).toBe(false);
        expect(catalogScanResultSchema.safeParse({
            documento: 'recibo',
            proveedorNombre: null,
            items: [{ ...scanItem, unidadMedida: 'caja' }],
            advertencias: [],
        }).success).toBe(false);
    });
    it('parses a bulk creation with shared warehouse and item defaults', () => {
        const parsed = createCatalogItemsBulkSchema.parse({
            warehouseId: '3',
            items: [
                {
                    nombre: 'Filtro de aceite',
                    codigo: 'FO-123',
                    precio: '8500',
                    cantidad: '4',
                    aPedido: false,
                    subcategoria: 'insumos',
                    unidadMedida: 'unidad',
                },
                {
                    nombre: 'Snorkel Hilux',
                    cantidad: 0,
                    aPedido: true,
                    subcategoria: 'accesorios',
                },
            ],
        });
        expect(parsed.warehouseId).toBe(3);
        expect(parsed.items[0]).toMatchObject({ precio: 8500, cantidad: 4, unidadMedida: 'unidad' });
        expect(parsed.items[1]).toMatchObject({
            precio: 0,
            cantidad: 0,
            aPedido: true,
            unidadMedida: 'unidad',
            subcategoria: 'accesorios',
        });
    });
    it('rejects an empty bulk scan', () => {
        expect(createCatalogItemsBulkSchema.safeParse({ items: [] }).success).toBe(false);
    });
});
