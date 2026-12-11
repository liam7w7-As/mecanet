import DatePicker from '../common/DatePicker';

/**
 * Styled calendar plus time for Chilean wall time. The native input stays as a
 * non-interactive value mirror so forms and assistive tooling always read the
 * same ISO-like local value.
 */
export default function RentalDateTimeField({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return <div className="rental-datetime-field">
    <span className="rental-datetime-label">{label}</span>
    <DatePicker label={`Elegir ${label.toLocaleLowerCase('es')}`} value={value} onChange={onChange} includeTime />
    <input type="datetime-local" className="sr-only" aria-hidden="true" tabIndex={-1}
      aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
  </div>;
}
