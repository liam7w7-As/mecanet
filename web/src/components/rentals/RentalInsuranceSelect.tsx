import { rentalInsuranceApplies } from '@unithor/shared';

import { rentalInput } from './rental-style';
import { formatClp } from '../../lib/formatters';

import type { RentalInsuranceType, RentalTariff } from '@unithor/shared';

export default function RentalInsuranceSelect({ id, insurances, tariff, categoriaRentacar, value, days, onChange }: {
  id: string;
  insurances: readonly RentalInsuranceType[];
  tariff?: RentalTariff | null;
  categoriaRentacar?: string | null;
  value: string | null;
  days: number;
  onChange: (value: string | null) => void;
}) {
  const selectedId = value ?? tariff?.seguroIncluidoId ?? '';
  const available = insurances.filter((insurance) => insurance.activo && rentalInsuranceApplies(insurance, categoriaRentacar));
  const selected = insurances.find((insurance) => insurance.id === selectedId);
  const unavailable = Boolean(selectedId && !available.some((insurance) => insurance.id === selectedId));
  const included = Boolean(selectedId && selectedId === tariff?.seguroIncluidoId);
  const unitPrice = (insurance: RentalInsuranceType) => categoriaRentacar
    ? insurance.preciosPorCategoria?.[categoriaRentacar] ?? insurance.precio : insurance.precio;
  if (!insurances.length && !selectedId) return null;

  return <div className="grid min-w-0 gap-2 text-sm text-brand-primaryInk">
    <label className="grid min-w-0 gap-1 font-semibold" htmlFor={id}>
      Seguro
      <select id={id} className={rentalInput} value={selectedId} disabled={!tariff}
        required={tariff?.seguroObligatorio} aria-invalid={unavailable || undefined}
        aria-describedby={`${id}-detail`} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{tariff?.seguroObligatorio ? 'Selecciona un seguro' : 'Sin seguro'}</option>
        {available.map((insurance) => <option key={insurance.id} value={insurance.id}>
          {insurance.nombre} · {insurance.id === tariff?.seguroIncluidoId ? 'Incluido · $0'
            : `${formatClp(unitPrice(insurance))} · ${insurance.cobro === 'diario' ? 'Diario' : 'Cobro único'}`}
        </option>)}
        {unavailable && <option value={selectedId} disabled>{selected?.nombre ?? selectedId} · No disponible</option>}
      </select>
    </label>
    <div id={`${id}-detail`} className="grid gap-1 text-xs">
      {tariff?.seguroObligatorio && <p className="font-semibold">Seguro obligatorio</p>}
      {unavailable && <p className="text-red-800">El seguro seleccionado ya no está disponible para esta categoría.</p>}
      {selected && <>
        {selected.descripcion && <p className="whitespace-pre-line break-words">{selected.descripcion}</p>}
        {selected.deducible && <p className="break-words">Deducible: {selected.deducible}</p>}
        <p>{included ? 'Incluido en la tarifa · $0' : `${formatClp(unitPrice(selected))} ${selected.cobro === 'diario'
          ? `× ${days || 1} días · Diario` : '· Cobro único'}`}</p>
      </>}
      {!available.length && !unavailable && <p className="text-brand-muted">No hay seguros disponibles para esta categoría.</p>}
    </div>
  </div>;
}
