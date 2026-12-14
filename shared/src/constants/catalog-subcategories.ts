/**
 * Subcategorías comerciales de ACC. La lista vive centralizada para que sumar
 * una nueva subcategoría no obligue a tocar la base ni la lógica de stock.
 */
export const CATALOG_ACC_SUBCATEGORIES = [
  'actualizaciones',
  'insumos',
  'accesorios',
  'aros',
] as const;

export type CatalogAccSubcategory = (typeof CATALOG_ACC_SUBCATEGORIES)[number];

export const CATALOG_ACC_SUBCATEGORY_LABELS: Record<CatalogAccSubcategory, string> = {
  actualizaciones: 'Actualizaciones',
  insumos: 'Insumos',
  accesorios: 'Accesorios',
  aros: 'Aros',
};

const normalize = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const ALIASES: Record<string, CatalogAccSubcategory> = {
  actualizacion: 'actualizaciones',
  actualizaciones: 'actualizaciones',
  update: 'actualizaciones',
  updates: 'actualizaciones',
  insumo: 'insumos',
  insumos: 'insumos',
  consumible: 'insumos',
  consumibles: 'insumos',
  accesorio: 'accesorios',
  accesorios: 'accesorios',
  accessory: 'accesorios',
  accessories: 'accesorios',
  aro: 'aros',
  aros: 'aros',
  rin: 'aros',
  rines: 'aros',
  wheel: 'aros',
  wheels: 'aros',
};

/** Acepta claves (`actualizaciones`) o etiquetas (`Actualizaciones`). */
export const parseCatalogAccSubcategory = (value: unknown): CatalogAccSubcategory | null => {
  if (typeof value !== 'string') return null;
  const key = normalize(value);
  if (!key) return null;
  return ALIASES[key] ?? null;
};
