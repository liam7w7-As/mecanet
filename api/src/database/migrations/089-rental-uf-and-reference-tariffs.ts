import { normalizeRentalCategoryName, rentalConfigurationSchema } from '@unithor/shared';
import { DataTypes, QueryTypes } from 'sequelize';

import type { RentalConfiguration } from '@unithor/shared';
import type { QueryInterface } from 'sequelize';

/** Reference prices from the D&P tariff sheet (daily/weekly CLP, monthly UF). */
const RENTAL_REFERENCE_VEHICLES = [
  { id: 'sedan', daily: 20_000, weekly: 100_000, monthlyUf: null },
  { id: 'hatchback', daily: 20_000, weekly: 100_000, monthlyUf: null },
  { id: 'pickup-24', daily: 40_000, weekly: 200_000, monthlyUf: 40 },
  { id: 'pickup-28', daily: 50_000, weekly: null, monthlyUf: 45 },
  { id: 'suv-m', daily: 40_000, weekly: null, monthlyUf: null },
  { id: 'suv-l', daily: 50_000, weekly: null, monthlyUf: null },
  { id: 'van', daily: 50_000, weekly: null, monthlyUf: null },
  { id: 'pickup-maxus', daily: 35_000, weekly: null, monthlyUf: null },
] as const;

const RENTAL_REFERENCE_LOCATIONS = [
  { id: 'central', nombre: 'OFICINA IQUIQUE', entrega: 0, devolucion: 0, fuera: 30_000, feriado: 40_000 },
  { id: 'aeropuerto-iquique', nombre: 'AEROPUERTO IQUIQUE', entrega: 30_000, devolucion: 30_000, fuera: 40_000, feriado: 40_000 },
  { id: 'hotel-iquique', nombre: 'HOTEL IQUIQUE', entrega: 20_000, devolucion: 20_000, fuera: 30_000, feriado: 40_000 },
  { id: 'hotel-alto-hospicio', nombre: 'HOTEL ALTO HOSPICIO', entrega: 30_000, devolucion: 30_000, fuera: 40_000, feriado: 40_000 },
] as const;

const RENTAL_REFERENCE_EXTRAS = [
  'Silla bebé', '6to neumático', 'Caja invierno', 'Baliza', 'Pértiga',
] as const;

const referenceSlug = (name: string): string =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Builds the complete sheet on top of the existing vehicle categories. */
export function buildReferenceRentalConfiguration(base: RentalConfiguration): RentalConfiguration {
  const next = structuredClone(base);
  for (const letter of ['A', 'B', 'C']) {
    const nombre = `Seguro ${letter}`;
    const existing = next.seguros.find((entry) => normalizeRentalCategoryName(entry.nombre) === normalizeRentalCategoryName(nombre))
      ?? (letter === 'A' ? next.seguros.find((entry) => normalizeRentalCategoryName(entry.nombre) === 'seguro contra choques') : undefined);
    const categories = existing?.categorias?.length ? existing.categorias : next.categorias.map(({ id }) => id);
    const prices = { precio: 1, preciosPorCategoria: Object.fromEntries(categories.map((id) => [id, 1])) };
    if (existing) Object.assign(existing, { nombre, ...prices });
    else next.seguros.push({ id: `seguro-${letter.toLowerCase()}`, nombre, descripcion: '', activo: false, cobro: 'unico', ...prices });
  }
  for (const nombre of RENTAL_REFERENCE_EXTRAS) {
    const existing = next.conceptos.find((entry) => entry.categoria === 'extra' &&
      (normalizeRentalCategoryName(entry.nombre) === normalizeRentalCategoryName(nombre)
        || (nombre === 'Silla bebé' && normalizeRentalCategoryName(entry.nombre) === 'asiento de bebe')));
    const prices = { cobro: 'diario' as const, precio: 1, precioSemanal: 1, precioMensualUF: 1 };
    if (existing) Object.assign(existing, { nombre, ...prices });
    else next.conceptos.push({ id: `extra-${referenceSlug(nombre)}`, nombre, categoria: 'extra', activo: false, ...prices });
  }
  for (const place of RENTAL_REFERENCE_LOCATIONS) {
    const existing = next.lugares.find((entry) => entry.id === place.id || entry.nombre === place.nombre);
    const prices = {
      nombre: place.nombre, entrega: place.entrega, devolucion: place.devolucion,
      entregaFueraHorario: place.fuera, devolucionFueraHorario: place.fuera,
      entregaFeriado: place.feriado, devolucionFeriado: place.feriado,
    };
    if (existing) Object.assign(existing, prices);
    else next.lugares.push({ id: place.id, activo: true, ...prices });
  }
  for (const row of RENTAL_REFERENCE_VEHICLES) {
    const category = next.categorias.find((entry) => entry.id === row.id);
    if (!category) continue;
    const prices = { precioDiario: row.daily, precioSemanal: row.weekly, precioMensualUF: row.monthlyUf };
    const existing = next.tarifas.find((entry) => entry.categoriaRentacar === row.id);
    if (existing) Object.assign(existing, prices);
    else next.tarifas.push({
      id: `tarifa-${row.id}`, nombre: category.nombre, descripcion: '', activa: true, prioridad: 100,
      tipoVehiculo: '', tamano: null, categoriaRentacar: row.id, modoPrecio: 'fijo',
      conceptos: {}, incluidos: [], ...prices,
    });
  }
  return rentalConfigurationSchema.parse(next);
}

/** Only an untouched default configuration is seeded; real edits are never overwritten. */
function isPristine(configuration: RentalConfiguration): boolean {
  return configuration.tarifas.length === 0 && configuration.seguros.length === 0
    && configuration.lugares.length === 1 && configuration.lugares[0]?.id === 'central'
    && configuration.conceptos.length === 4;
}

/** Additive and retryable: creates the UF cache and seeds the reference sheet once. */
export async function up(qi: QueryInterface): Promise<void> {
  const tables = new Set((await qi.showAllTables()).map(String));
  if (!tables.has('uf_rates')) {
    await qi.createTable('uf_rates', {
      fecha: { type: DataTypes.DATEONLY, allowNull: false, primaryKey: true },
      valor: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      fuente: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'findic.cl' },
      created_at: { type: DataTypes.DATE, allowNull: false },
      updated_at: { type: DataTypes.DATE, allowNull: false },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }
  const rows = await qi.sequelize.query<{ configuration: string; revision: number }>(
    'SELECT configuration, revision FROM rental_configurations WHERE id = 1',
    { type: QueryTypes.SELECT },
  );
  if (rows[0]?.revision !== 1) return;
  const current = rentalConfigurationSchema.parse(
    typeof rows[0].configuration === 'string' ? JSON.parse(rows[0].configuration) : rows[0].configuration,
  );
  if (!isPristine(current)) return;
  const seeded = buildReferenceRentalConfiguration(current);
  await qi.sequelize.query(
    'UPDATE rental_configurations SET configuration = :configuration, revision = revision + 1, updated_at = NOW() WHERE id = 1 AND revision = 1',
    { replacements: { configuration: JSON.stringify(seeded) }, type: QueryTypes.UPDATE },
  );
}

export async function down(qi: QueryInterface): Promise<void> {
  await qi.dropTable('uf_rates');
}
