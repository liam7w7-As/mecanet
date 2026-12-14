import { rentalInput } from './rental-style';

import type { RentalLocationSchedule } from '@unithor/shared';

export const RENTAL_SCHEDULE_LABELS: Record<RentalLocationSchedule, string> = {
  normal: 'Horario normal', fueraHorario: 'Fuera de horario', feriado: 'Feriado',
};

export default function RentalLocationScheduleSelect({ title, value, onChange }: {
  title: string;
  value: RentalLocationSchedule;
  onChange: (value: RentalLocationSchedule) => void;
}) {
  return <label className="grid gap-1 text-sm">Horario
    <select aria-label={`Horario de ${title.toLocaleLowerCase('es')}`} className={rentalInput} value={value}
      onChange={(event) => onChange(event.target.value as RentalLocationSchedule)}>
      <option value="normal">Normal</option>
      <option value="fueraHorario">{RENTAL_SCHEDULE_LABELS.fueraHorario}</option>
      <option value="feriado">{RENTAL_SCHEDULE_LABELS.feriado}</option>
    </select>
  </label>;
}
