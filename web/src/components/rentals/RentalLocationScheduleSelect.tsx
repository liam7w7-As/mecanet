import { rentalInput } from './rental-style';

import type { RentalLocationSchedule } from '@unithor/shared';

export default function RentalLocationScheduleSelect({ title, value, onChange }: {
  title: string;
  value: RentalLocationSchedule;
  onChange: (value: RentalLocationSchedule) => void;
}) {
  return <label className="grid gap-1 text-sm">Horario
    <select aria-label={`Horario de ${title.toLocaleLowerCase('es')}`} className={rentalInput} value={value}
      onChange={(event) => onChange(event.target.value as RentalLocationSchedule)}>
      <option value="normal">Normal</option>
      <option value="fueraHorario">Fuera de horario</option>
      <option value="feriado">Feriado</option>
    </select>
  </label>;
}
