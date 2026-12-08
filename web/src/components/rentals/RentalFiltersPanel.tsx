import { RENTAL_VEHICLE_SIZES } from '@unithor/shared';
import { useId } from 'react';

import { rentalInput } from './rental-style';

import type { RentalVehicle } from '@unithor/shared';

export interface RentalListFilters {
  tamano?: string; tipoVehiculo?: string; estado?: string; etapa?: string;
  fechaDesde?: string; fechaHasta?: string; retiroDesde?: string; retiroHasta?: string;
  devolucionDesde?: string; devolucionHasta?: string; modelo?: string; tarifa?: string;
}

const dateLabels = {
  fechaDesde: 'Creada desde', fechaHasta: 'Creada hasta', retiroDesde: 'Retiro desde',
  retiroHasta: 'Retiro hasta', devolucionDesde: 'Devolución desde', devolucionHasta: 'Devolución hasta',
} as const;

export const validRentalFilterDates = (filters: RentalListFilters) =>
  (['fecha', 'retiro', 'devolucion'] as const).every((prefix) => {
    const from = filters[`${prefix}Desde`]; const to = filters[`${prefix}Hasta`];
    return !from || !to || from <= to;
  });

type FilterVehicle = RentalVehicle & { tipoVehiculo?: string | null; tamano?: string | null };
export const rentalVehicleType = (vehicle: FilterVehicle) => vehicle.tipoVehiculo || vehicle.tarifa?.tipoVehiculo || '';
export const rentalVehicleSize = (vehicle: FilterVehicle) => vehicle.tamano || vehicle.tarifa?.tamano || '';
export const filterRentalVehicles = (vehicles: FilterVehicle[], q: string, filters: RentalListFilters) => vehicles.filter((vehicle) =>
  (!filters.tamano || rentalVehicleSize(vehicle) === filters.tamano) &&
  (!filters.tipoVehiculo || rentalVehicleType(vehicle).toLocaleLowerCase().includes(filters.tipoVehiculo.trim().toLocaleLowerCase())) &&
  (!filters.tarifa || Boolean(vehicle.tarifa) === (filters.tarifa === 'con')) &&
  [vehicle.patente, vehicle.marca, vehicle.modelo, rentalVehicleType(vehicle), vehicle.tarifa?.tarifaNombre, vehicle.sucursal]
    .join(' ').toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));

export default function RentalFiltersPanel({ values, onChange, onClear, dates = false, stage = false, tariff = false, types = [], children }: {
  values: RentalListFilters; onChange: (key: keyof RentalListFilters, value: string) => void; onClear: () => void;
  dates?: boolean | 'movement'; stage?: boolean; tariff?: boolean; types?: string[]; children?: React.ReactNode;
}) {
  const typeList = useId();
  return <div id="rental-filters" className="grid items-end gap-2 rounded-xl border border-brand-line bg-white p-3 sm:grid-cols-3 xl:grid-cols-4">
    <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Tamaño
      <select className={rentalInput} value={values.tamano ?? ''} onChange={(event) => onChange('tamano', event.target.value)}>
        <option value="">Todos los tamaños</option>{RENTAL_VEHICLE_SIZES.map((size) => <option key={size}>{size}</option>)}
      </select></label>
    <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Tipo de vehículo
      <input className={rentalInput} maxLength={80} list={typeList} placeholder="Todos los tipos" value={values.tipoVehiculo ?? ''}
        onChange={(event) => onChange('tipoVehiculo', event.target.value)} />
      <datalist id={typeList}>{[...new Set(types.filter(Boolean))].sort().map((type) => <option key={type} value={type} />)}</datalist>
    </label>
    {tariff && <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Tarifa asignada
      <select className={rentalInput} value={values.tarifa ?? ''} onChange={(event) => onChange('tarifa', event.target.value)}>
        <option value="">Todas las tarifas</option><option value="con">Con tarifa</option><option value="sin">Sin tarifa</option>
      </select></label>}
    {stage && <label className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">Etapa del arriendo
      <select className={rentalInput} value={values.etapa ?? ''} onChange={(event) => onChange('etapa', event.target.value)}>
        <option value="">Todas las etapas</option><option value="sin_entregar">Sin entregar</option><option value="en_arriendo">En arriendo</option><option value="devuelto">Devuelto</option>
      </select></label>}
    {dates && Object.entries(dateLabels).filter(([key]) => dates !== 'movement' || !key.startsWith('fecha')).map(([key, label]) => <label key={key} className="grid min-w-0 gap-1 text-xs font-semibold text-brand-primaryInk">{label}
      <input type="date" className={rentalInput} value={values[key as keyof RentalListFilters] ?? ''}
        onChange={(event) => onChange(key as keyof RentalListFilters, event.target.value)} /></label>)}
    {children}
    <button type="button" className="insights-secondary justify-self-start" onClick={onClear}>Limpiar</button>
  </div>;
}
