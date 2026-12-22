import { RENTAL_BUSINESS_DAYS } from '@unithor/shared';

import { RentalTimeSelect } from './RentalDateTimeField';
import { rentalTimeLabel } from '../../hooks/useRentals';

import type { RentalBusinessHours } from '@unithor/shared';

const dayLabels = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const standardPeriod = { desde: '09:00', hasta: '18:00' };

export default function RentalBusinessHoursEditor({ value, onChange }: {
  value?: RentalBusinessHours;
  onChange: (value: RentalBusinessHours) => void;
}) {
  if (!value) return <div className="grid justify-items-start gap-2">
    <p>Configura los días de atención para calcular automáticamente los recargos de las cotizaciones.</p>
    <button type="button" className="rental-config-button" onClick={() => onChange({
      dias: { lunes: standardPeriod, martes: standardPeriod, miercoles: standardPeriod, jueves: standardPeriod, viernes: standardPeriod, sabado: null, domingo: null },
      feriados: [],
    })}>Configurar horario</button>
  </div>;

  return <div className="grid gap-4">
    <p><strong>{rentalTimeLabel}</strong>. Desde la hora de cierre se aplica la tarifa fuera de horario del lugar. Los feriados configurados tienen prioridad.</p>
    <div className="rental-config-table-wrap">
      <table className="rental-config-table rac-hours" aria-label="Horario de atención">
        <thead><tr><th>Día</th><th>Atiende</th><th>Apertura</th><th>Cierre</th></tr></thead>
        <tbody>
          {RENTAL_BUSINESS_DAYS.map((day, index) => {
            const period = value.dias[day];
            const label = dayLabels[index];
            const setPeriod = (next: typeof period) => onChange({ ...value, dias: { ...value.dias, [day]: next } });
            return <tr key={day}>
              <td data-label="Día">{label}</td>
              <td data-label="Atiende">
                <input type="checkbox" aria-label={`Atiende el ${label}`} checked={Boolean(period)}
                  onChange={(event) => setPeriod(event.target.checked ? standardPeriod : null)} />
              </td>
              {([['desde', 'Apertura'], ['hasta', 'Cierre']] as const).map(([key, title]) =>
                <td key={key} data-label={title}>
                  <RentalTimeSelect label={`${title.toLowerCase()} del ${label.toLowerCase()}`} disabled={!period}
                    value={period?.[key] ?? ''} onChange={(time) => { if (period) setPeriod({ ...period, [key]: time }); }} />
                </td>)}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
    <div className="grid justify-items-start gap-2">
      <h3>Feriados</h3>
      {value.feriados.map((date, index) => <div key={index} className="rac-holiday">
        <input type="date" aria-label={`Feriado ${index + 1}`} value={date} onChange={(event) =>
          onChange({ ...value, feriados: value.feriados.map((day, offset) => index === offset ? event.target.value : day) })} />
        <button type="button" className="rental-config-button" aria-label={`Quitar feriado ${index + 1}`}
          onClick={() => onChange({ ...value, feriados: value.feriados.filter((_, offset) => offset !== index) })}>Quitar</button>
      </div>)}
      <button type="button" className="rental-config-button" disabled={value.feriados.length >= 366 || value.feriados.includes('')}
        onClick={() => onChange({ ...value, feriados: [...value.feriados, ''] })}>Agregar feriado</button>
    </div>
  </div>;
}
