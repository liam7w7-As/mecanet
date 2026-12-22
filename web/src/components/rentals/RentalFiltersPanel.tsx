import { useSearchParams } from 'react-router-dom';

import { rentalInput } from './rental-style';
import { useRentalConfiguration } from '../../hooks/useRentalConfiguration';
import { rentalTimeLabel } from '../../hooks/useRentals';

import './rental-filters.css';

import type { RentalVehicle, RentalVehicleCategory } from '@unithor/shared';
import type { ReactNode } from 'react';

export interface RentalListFilters {
  categoriaRentacar?: string; fechaDesde?: string; fechaHasta?: string;
  tamano?: string; tipoVehiculo?: string; estado?: string; etapa?: string;
  retiroDesde?: string; retiroHasta?: string; devolucionDesde?: string; devolucionHasta?: string;
}

export const validRentalFilterDates = (filters: RentalListFilters) =>
  (['fecha', 'retiro', 'devolucion'] as const).every((prefix) => {
    const from = filters[`${prefix}Desde`]; const to = filters[`${prefix}Hasta`];
    return !from || !to || from <= to;
  });

const filterKeys = ['categoriaRentacar', 'fechaDesde', 'fechaHasta', 'q'] as const;
type FilterKey = typeof filterKeys[number];
type FilterValues = Partial<Record<FilterKey, string>>;

/** URL-backed filters stay consistent when navigating between rental views. */
export function useRentalListFilters() {
  const [params, setParams] = useSearchParams();
  const values: FilterValues = {};
  for (const key of filterKeys) {
    const value = params.get(key);
    if (value) values[key] = key === 'q' ? value.slice(0, 100) : value;
  }
  const change = (updates: FilterValues) => setParams((current) => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    return next;
  }, { replace: true });
  return {
    values,
    setFilter: (key: FilterKey, value: string) => change({ [key]: value }),
    clear: (dates = true) => change(dates
      ? { categoriaRentacar: '', fechaDesde: '', fechaHasta: '', q: '' }
      : { categoriaRentacar: '', q: '' }),
  };
}

const field = 'grid min-w-0 max-w-full gap-1 text-xs font-semibold text-brand-primaryInk';

export function matchesRentalCategory(vehicle: RentalVehicle, category: string): boolean {
  const vehicleCategory = vehicle.categoriaRentacar === undefined
    ? vehicle.tarifa?.categoriaRentacar : vehicle.categoriaRentacar;
  return !category || (category === 'sin_categoria' ? !vehicleCategory : vehicleCategory === category);
}

export function RentalCategorySelect({ categories, value, onChange }: {
  categories: readonly RentalVehicleCategory[]; value: string; onChange: (value: string) => void;
}) {
  return <label className={`${field} w-full sm:w-48`}>Categoría Rent a Car
    <select className={rentalInput} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">Todas las categorías</option>
      {categories.map(({ id, nombre, activo }) => <option key={id} value={id}>{nombre}{activo ? '' : ' (inactiva)'}</option>)}
      {value && value !== 'sin_categoria' && !categories.some(({ id }) => id === value) && <option value={value}>{value}</option>}
      <option value="sin_categoria">Sin categoría</option>
    </select>
  </label>;
}

export default function RentalFiltersPanel({ values, onChange, onClear, dates = true, searchLabel, searchPlaceholder, children }: {
  values: FilterValues; onChange: (key: FilterKey, value: string) => void; onClear: () => void;
  dates?: boolean; searchLabel: string; searchPlaceholder: string; children?: ReactNode;
}) {
  const configuration = useRentalConfiguration();
  const categories = configuration.data?.configuration.categorias ?? [];
  const category = values.categoriaRentacar ?? '';
  const hasFilters = Boolean(category || values.q || (dates && (values.fechaDesde || values.fechaHasta)));
  return <div className="rental-list-filters flex flex-wrap items-end gap-2" role="group" aria-label="Filtros de Rent a Car">
    <RentalCategorySelect categories={categories} value={category} onChange={(value) => onChange('categoriaRentacar', value)} />
    {dates && ([['fechaDesde', 'Desde'], ['fechaHasta', 'Hasta']] as const).map(([key, label]) =>
      <label key={key} className={`${field} rental-list-filter-date w-36`}>{label}
        <input type="date" className={rentalInput} value={values[key] ?? ''} onChange={(event) => onChange(key, event.target.value)} />
      </label>)}
    <label className={`${field} w-56`}>{searchLabel}
      <input type="search" className={rentalInput} maxLength={100} value={values.q ?? ''} placeholder={searchPlaceholder}
        onChange={(event) => onChange('q', event.target.value)} />
    </label>
    {hasFilters && <button type="button" className="insights-secondary" onClick={onClear}>Limpiar</button>}
    {children}
    {configuration.isError && <button type="button" className="insights-secondary" onClick={() => void configuration.refetch()}>
      Reintentar categorías
    </button>}
    <span className="col-span-full text-xs text-brand-muted md:ml-auto md:py-3">{rentalTimeLabel}</span>
  </div>;
}
