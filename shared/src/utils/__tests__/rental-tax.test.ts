import { describe, expect, it } from 'vitest';

import { getRentalPayableAmount, getRentalPayableTotal, withRentalTax } from '../rental-pricing.js';

import type { RentalBookingDetails } from '../../schemas/rental.schema.js';

const detail = (total: number) => ({ total, precioDiario: 85000, dias: 3, cargos: { entrega: 30000 }, adicionales: [] }) as unknown as RentalBookingDetails;

describe('Rental net prices and payable IVA snapshots', () => {
  it('adds IVA once without rewriting net unit prices or the stored net total', () => {
    const original = detail(330000);
    const taxed = withRentalTax(original);
    expect(taxed.impuestos).toEqual({ neto: 330000, iva: 62700, total: 392700 });
    expect(taxed.precioDiario).toBe(85000); expect(taxed.total).toBe(330000);
    expect(original.impuestos).toBeUndefined();
    expect(getRentalPayableTotal(taxed)).toBe(392700);
    expect(getRentalPayableTotal(withRentalTax(taxed))).toBe(392700);
  });
  it('keeps historical signed amounts unchanged without the fiscal marker', () => {
    expect(getRentalPayableTotal(detail(330000))).toBe(330000);
    expect(getRentalPayableAmount(detail(330000), 350000)).toBe(350000);
  });
  it('recalculates the tax after repricing and rounds a combined surcharge only once', () => {
    const taxed = withRentalTax(detail(1));
    expect(getRentalPayableAmount(taxed, 3)).toBe(4);
    const changed = { ...taxed, total: 100000 };
    expect(getRentalPayableTotal(changed)).toBe(119000);
    expect(withRentalTax(changed).impuestos).toEqual({ neto: 100000, iva: 19000, total: 119000 });
  });
});
