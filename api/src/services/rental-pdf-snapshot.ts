import type { RentalActDetail, RentalActSnapshot, RentalBookingDetails } from '@unithor/shared';

export type RentalActPdfDetail = Omit<RentalActDetail, 'snapshot'> & {
  snapshot: RentalActPdfSnapshot | null;
};

type Coverage = Pick<RentalBookingDetails, 'categoriaRentacar' | 'categoriaRentacarNombre' | 'seguro'>;
export type RentalActPdfSnapshot = RentalActSnapshot & Coverage & { detalle?: RentalBookingDetails };

/** Confirmed acts must never fill holes in their historical snapshot from a mutable booking. */
export const rentalActPdfCoverage = (snapshot: RentalActPdfSnapshot): Coverage => ({
  categoriaRentacar: snapshot.categoriaRentacar ?? snapshot.detalle?.categoriaRentacar,
  categoriaRentacarNombre: snapshot.categoriaRentacarNombre ?? snapshot.detalle?.categoriaRentacarNombre,
  seguro: snapshot.seguro === undefined ? snapshot.detalle?.seguro : snapshot.seguro,
});

const money = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP' });

/** Render only the saved coverage. Historical documents never consult today's catalog. */
export const rentalInsurancePdfDetails = (seguro: RentalBookingDetails['seguro']): [string, string][] => seguro ? [
  ['Seguro', seguro.nombre],
  ['Cobertura', seguro.descripcion || '-'],
  ['Cobro del seguro', seguro.cobro === 'diario' ? 'Diario' : 'Único por arriendo'],
  ['Precio unitario del seguro', money.format(seguro.precioUnitario)],
  ['Importe del seguro', `${money.format(seguro.total)}${seguro.incluido ? ' (incluido en la tarifa)' : ''}`],
  ...(seguro.deducible ? [['Deducible', seguro.deducible] as [string, string]] : []),
] : [];

export const rentalCategoryPdfLabel = (detail: Pick<RentalBookingDetails, 'categoriaRentacar' | 'categoriaRentacarNombre'>): string =>
  detail.categoriaRentacarNombre || detail.categoriaRentacar || 'Sin categoría';
