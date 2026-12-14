import { RENTAL_BUSINESS_DAYS } from '@unithor/shared';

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
    <p>Horario de Chile. Desde la hora de cierre se aplica la tarifa fuera de horario del lugar. Los feriados configurados tienen prioridad.</p>
    <div className="rental-config-table-wrap"><table className="rental-config-table">
      <thead><tr><th scope="col">Día</th><th scope="col">Atiende</th><th scope="col">Apertura</th><th scope="col">Cierre</th></tr></thead>
      <tbody>{RENTAL_BUSINESS_DAYS.map((day, index) => {
        const period = value.dias[day];
        const label = dayLabels[index];
        return <tr key={day}>
          <th scope="row">{label}</th>
          <td><input type="checkbox" aria-label={`Atiende el ${label}`} checked={Boolean(period)}
            onChange={(event) => onChange({ ...value, dias: { ...value.dias, [day]: event.target.checked ? standardPeriod : null } })} /></td>
          <td><input type="time" aria-label={`Apertura del ${label}`} disabled={!period} value={period?.desde ?? ''}
            onChange={(event) => { if (period) onChange({ ...value, dias: { ...value.dias, [day]: { ...period, desde: event.target.value } } }); }} /></td>
          <td><input type="time" aria-label={`Cierre del ${label}`} disabled={!period} value={period?.hasta ?? ''}
            onChange={(event) => { if (period) onChange({ ...value, dias: { ...value.dias, [day]: { ...period, hasta: event.target.value } } }); }} /></td>
        </tr>;
      })}</tbody>
    </table></div>
    <div className="grid justify-items-start gap-2">
      <h3>Feriados</h3>
      {value.feriados.map((date, index) => <div key={index} className="flex flex-wrap items-center gap-2">
        <input type="date" aria-label={`Feriado ${index + 1}`} value={date} onChange={(event) =>
          onChange({ ...value, feriados: value.feriados.map((day, offset) => index === offset ? event.target.value : day) })} />
        <button type="button" className="insights-secondary" aria-label={`Quitar feriado ${index + 1}`}
          onClick={() => onChange({ ...value, feriados: value.feriados.filter((_, offset) => offset !== index) })}>Quitar</button>
      </div>)}
      <button type="button" className="insights-secondary" disabled={value.feriados.length >= 366 || value.feriados.includes('')}
        onClick={() => onChange({ ...value, feriados: [...value.feriados, ''] })}>Agregar feriado</button>
    </div>
  </div>;
}
