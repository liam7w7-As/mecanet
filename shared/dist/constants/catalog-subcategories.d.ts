/**
 * Subcategorías comerciales de ACC. La lista vive centralizada para que sumar
 * una nueva subcategoría no obligue a tocar la base ni la lógica de stock.
 */
export declare const CATALOG_ACC_SUBCATEGORIES: readonly ["actualizaciones", "insumos", "accesorios", "aros"];
export type CatalogAccSubcategory = (typeof CATALOG_ACC_SUBCATEGORIES)[number];
export declare const CATALOG_ACC_SUBCATEGORY_LABELS: Record<CatalogAccSubcategory, string>;
/** Acepta claves (`actualizaciones`) o etiquetas (`Actualizaciones`). */
export declare const parseCatalogAccSubcategory: (value: unknown) => CatalogAccSubcategory | null;
