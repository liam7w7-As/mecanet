import { useId } from 'react';

import { rentalInput } from './rental-style';
import { rentalTimeLabel } from '../../hooks/useRentals';

import './rental-time.css';

const options = (count: number) => Array.from({ length: count }, (_, index) => {
  const digits = String(index).padStart(2, '0');
  return <option key={digits} value={digits}>{digits}</option>;
});
const hours = options(24);
const minutes = options(60);

interface TimeProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
}

export function RentalTimeSelect({ label, value, onChange, disabled, required, invalid, describedBy }: TimeProps & {
  invalid?: boolean;
  describedBy?: string;
}) {
  const [hour, minute = ''] = value.split(':');
  const props = { className: rentalInput, disabled, required, 'aria-invalid': invalid, 'aria-describedby': describedBy };
  return <span className="rental-time-select">
    <select {...props} aria-label={`Hora de ${label}`} value={hour}
      onChange={(event) => onChange(`${event.target.value}:${minute}`)}>
      {!value && <option value="">--</option>}
      {hours}
    </select>
    <span aria-hidden="true">:</span>
    <select {...props} aria-label={`Minutos de ${label}`} value={minute}
      onChange={(event) => onChange(`${hour}:${event.target.value}`)}>
      {!value && <option value="">--</option>}
      {minutes}
    </select>
  </span>;
}

/** Values and bounds are Chilean wall times. The caller validates the full instant. */
export default function RentalDateTimeField({
  label, timeLabel = label.toLocaleLowerCase('es'), value, onChange, min, max, required, disabled, error,
}: TimeProps & {
  timeLabel?: string;
  min?: string;
  max?: string;
  error?: string;
}) {
  const hintId = useId();
  const date = value.slice(0, 10);
  const time = (value || max || min)?.slice(11, 16) || '09:00';
  const describedBy = error ? `${hintId} ${hintId}-error` : hintId;
  return <fieldset className="min-w-0 text-sm font-semibold text-brand-primaryInk" disabled={disabled}>
    <legend className="mb-1">{label}</legend>
    <div className="rental-date-time">
      <input type="date" aria-label={`Fecha de ${timeLabel}`} className={rentalInput} required={required}
        aria-describedby={describedBy} aria-invalid={Boolean(error)}
        min={min?.slice(0, 10)} max={max?.slice(0, 10)} value={date}
        onChange={(event) => onChange(event.target.value ? `${event.target.value}T${time}` : '')} />
      <RentalTimeSelect label={timeLabel} value={time} disabled={!date} required={required}
        invalid={Boolean(error)} describedBy={describedBy} onChange={(next) => onChange(`${date}T${next}`)} />
    </div>
    <span id={hintId} className="text-xs font-normal text-brand-muted">{rentalTimeLabel}</span>
    {error && <p id={`${hintId}-error`} role="alert" className="text-sm font-normal text-red-800">{error}</p>}
  </fieldset>;
}
