import { fromRentalLocalTime, toRentalLocalTime } from '@unithor/shared';
import { TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DayPicker } from 'react-day-picker';
import { es } from 'react-day-picker/locale';

import 'react-day-picker/style.css';

import { useRentalCalendar } from '../../hooks/useRentals';

import type { RentalCalendarBooking } from '@unithor/shared';
import type { ReactNode } from 'react';

const pad = (value: number): string => String(value).padStart(2, '0');
const dateValue = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const parseDay = (value: string): Date | undefined => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : undefined;
};
const monthKey = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
const timeOf = (value: string, fallback: string): string => value.split('T')[1]?.slice(0, 5) || fallback;

/** Every civil day the booking occupies, inclusive, in Chilean time. */
const occupiedDays = (booking: RentalCalendarBooking): Date[] => {
  const from = parseDay(toRentalLocalTime(new Date(booking.retiroAt)));
  const to = parseDay(toRentalLocalTime(new Date(booking.finOcupacionAt)));
  if (!from || !to) return [];
  const days: Date[] = [];
  for (const cursor = new Date(from); cursor <= to && days.length < 370; cursor.setDate(cursor.getDate() + 1)) {
    days.push(new Date(cursor));
  }
  return days;
};

const hourOptions = Array.from({ length: 24 }, (_, hour) => pad(hour));
const baseMinutes = [0, 15, 30, 45];
function TimeSelect({ label, value, fallback, onChange }: {
  label: string; value: string; fallback: string; onChange: (time: string) => void;
}) {
  const time = timeOf(value, fallback);
  const [hour, minute] = time.split(':');
  const minutes = [...new Set([...baseMinutes, Number(minute)])].sort((a, b) => a - b);
  return <span className="rental-range-time" role="group" aria-label={label}>
    <select aria-label={`Hora de ${label}`} value={hour} onChange={(event) => onChange(`${event.target.value}:${minute}`)}>
      {hourOptions.map((option) => <option key={option} value={option}>{option}</option>)}
    </select>
    <span aria-hidden="true">:</span>
    <select aria-label={`Minutos de ${label}`} value={minute} onChange={(event) => onChange(`${hour}:${event.target.value}`)}>
      {minutes.map((option) => <option key={option} value={pad(option)}>{pad(option)}</option>)}
    </select>
  </span>;
}

/**
 * Month calendar with the selected range marked. Existing reservations can be
 * overlaid so the customer sees which vehicle is already out.
 */
export default function RentalDateRangeField({ retiro, devolucion, onChange, vehicleId, showAvailability = true, children }: {
  retiro: string;
  devolucion: string;
  onChange: (range: { retiro: string; devolucion: string }) => void;
  vehicleId?: number;
  showAvailability?: boolean;
  children?: ReactNode;
}) {
  const start = parseDay(retiro);
  const end = parseDay(devolucion);
  const [month, setMonth] = useState(() => monthKey(start ?? new Date()));
  const [showReservations, setShowReservations] = useState(true);
  // Presets and the hidden inputs can move the start date to another month.
  const startDate = retiro.slice(0, 10);
  useEffect(() => {
    if (startDate) setMonth(startDate.slice(0, 7));
  }, [startDate]);
  const calendar = useRentalCalendar({ mes: month, pendientes: true }, showAvailability && showReservations);
  const bookings: RentalCalendarBooking[] = Array.isArray(calendar.data?.reservas) ? calendar.data.reservas : [];
  const mine = vehicleId ? bookings.filter((booking) => booking.fleetVehicleId === vehicleId) : [];
  const others = bookings.filter((booking) => booking.fleetVehicleId !== vehicleId);
  const startTime = fromRentalLocalTime(retiro);
  const endTime = fromRentalLocalTime(devolucion);
  const conflict = Boolean(vehicleId && startTime && endTime && endTime > startTime && mine.some((booking) =>
    Date.parse(booking.retiroAt) < endTime.getTime() && Date.parse(booking.finOcupacionAt) > startTime.getTime()));
  const retiroFallback = '09:00';
  const devolucionFallback = '09:00';
  const setTime = (key: 'retiro' | 'devolucion', time: string) => {
    if (key === 'retiro') onChange({ retiro: `${retiro.slice(0, 10)}T${time}`, devolucion });
    else onChange({ retiro, devolucion: `${devolucion.slice(0, 10)}T${time}` });
  };
  const syncMonth = (date: Date): void => setMonth(monthKey(date));

  return <div className="rental-range-field">
    <div className="rental-range-calendar-column">
    <DayPicker
      className="unithor-calendar rental-range-calendar"
      mode="range"
      required
      selected={start ? { from: start, to: end } : undefined}
      defaultMonth={start}
      month={new Date(`${month}-01T12:00:00`)}
      onMonthChange={syncMonth}
      onSelect={(range) => {
        if (!range?.from) return;
        const from = dateValue(range.from);
        const to = range.to ? dateValue(range.to) : from;
        onChange({
          retiro: `${from}T${timeOf(retiro, retiroFallback)}`,
          devolucion: `${to}T${timeOf(devolucion, devolucionFallback)}`,
        });
      }}
      locale={es}
      weekStartsOn={1}
      fixedWeeks
      showOutsideDays
      disabled={{ before: parseDay(toRentalLocalTime(new Date())) ?? new Date() }}
      modifiers={{ reservadoMio: mine.flatMap(occupiedDays), reservadoOtro: others.flatMap(occupiedDays) }}
      modifiersClassNames={{ reservadoMio: 'rental-day-mine', reservadoOtro: 'rental-day-other' }}
    />
    {showAvailability && <div className="rental-range-availability">
      <label>
        <input type="checkbox" checked={showReservations} onChange={(event) => setShowReservations(event.target.checked)} />
        Ver reservas
      </label>
      <span className="rental-range-legend"><i className="rental-day-mine" />Este vehículo</span>
      {showReservations && <span className="rental-range-legend"><i className="rental-day-other" />Otros</span>}
      {calendar.isFetching && <span className="rental-quote-muted">Cargando…</span>}
      {calendar.isError && <button type="button" className="underline" onClick={() => void calendar.refetch()}>Reintentar</button>}
    </div>}
    </div>
    <div className="rental-range-side">
      <div className="rental-range-times">
        <label>Retiro
          <TimeSelect label="retiro" value={retiro} fallback={retiroFallback}
            onChange={(time) => setTime('retiro', time)} />
        </label>
        <label>Devolución
          <TimeSelect label="devolución" value={devolucion} fallback={devolucionFallback}
            onChange={(time) => setTime('devolucion', time)} />
        </label>
      </div>
      {children}
      {conflict && <p role="alert" className="rental-quote-error">
        <TriangleAlert aria-hidden="true" /> Este vehículo ya tiene una reserva que se cruza con las fechas elegidas.
      </p>}
      <input type="datetime-local" className="sr-only" aria-hidden="true" tabIndex={-1}
        aria-label="Fecha y hora de retiro" value={retiro}
        onChange={(event) => onChange({ retiro: event.target.value, devolucion })} />
      <input type="datetime-local" className="sr-only" aria-hidden="true" tabIndex={-1}
        aria-label="Fecha y hora de devolución" value={devolucion}
        onChange={(event) => onChange({ retiro, devolucion: event.target.value })} />
    </div>
  </div>;
}
