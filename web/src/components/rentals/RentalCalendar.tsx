import {
  getDaysInRentalMonth, RENTAL_RETURN_GRACE_MS, RENTAL_VEHICLE_SIZES, rentalCalendarMonthSchema, toRentalLocalTime,
} from '@unithor/shared';
import { CalendarDays, ChevronLeft, ChevronRight, FileCheck2, FileText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';

import { formatRentalDate, rentalPath, rentalTimeLabel, useRentalCalendar } from '../../hooks/useRentals';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import FormDialog from '../common/FormDialog';

import type { RentalListFilters } from './RentalFiltersPanel';
import type { RentalCalendarBooking, RentalCalendarVehicle } from '@unithor/shared';
import type { CSSProperties } from 'react';

import './rental-calendar.css';

const calendarLabels = {
  confirmada: 'Confirmada',
  en_arriendo: 'En arriendo',
  atrasada: 'Devolución atrasada',
  devuelta: 'Devuelta',
  pendiente: 'Pendiente de depósito',
} as const;
type CalendarTone = keyof typeof calendarLabels;
const toneFor = (booking: RentalCalendarBooking): CalendarTone => {
  if (booking.estado === 'pendiente') return 'pendiente';
  if (booking.estado === 'devuelto') return 'devuelta';
  if (!booking.entregadoAt) return 'confirmada';
  return Date.parse(booking.finOcupacionAt) > Date.parse(booking.devolucionAt) + RENTAL_RETURN_GRACE_MS
    ? 'atrasada' : 'en_arriendo';
};

const monthLabel = new Intl.DateTimeFormat('es-CL', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const weekdayShort = new Intl.DateTimeFormat('es-CL', { weekday: 'short', timeZone: 'UTC' });
const calendarDay = (month: string, day: number) => new Date(`${month}-${String(day).padStart(2, '0')}T12:00:00Z`);

const datePosition = (value: string, month: string, days: number): number => {
  const local = toRentalLocalTime(new Date(value));
  const localMonth = local.slice(0, 7);
  if (localMonth < month) return 0;
  if (localMonth > month) return days;
  return Number(local.slice(8, 10)) - 1 +
    (Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16))) / 1440;
};

const layoutBookings = (bookings: RentalCalendarBooking[], month: string, days: number) => {
  const laneEnds: number[] = [];
  return bookings.map((booking) => {
    // Give an appointment shorter than a few hours a focusable marker.
    const start = Math.min(days - 0.15, datePosition(booking.retiroAt, month, days));
    const end = Math.min(days, Math.max(start + 0.15, datePosition(booking.finOcupacionAt, month, days)));
    const free = laneEnds.findIndex((last) => last <= start);
    const lane = free === -1 ? laneEnds.length : free;
    laneEnds[lane] = end;
    return { booking, lane, start, end };
  });
};

function CalendarBookingDialog({ booking, vehicle, onClose, onContract }: {
  booking: RentalCalendarBooking; vehicle: RentalCalendarVehicle; onClose: () => void; onContract: () => void;
}) {
  const tone = toneFor(booking);
  return (
    <FormDialog id="rental-calendar-booking" title="Detalle del arriendo" code={booking.codigo}
      context={vehicle.patente} headerVariant="brand" headerIcon={<CalendarDays aria-hidden="true" />}
      className="rental-dialog rental-calendar-dialog" dirty={false} pending={false} onClose={onClose} scrollBody
      onSubmit={(event) => event.preventDefault()} submitLabel="" hideSubmit submitDisabled statusText={rentalTimeLabel}>
      <div className="grid gap-4 p-4 text-sm text-brand-primaryInk sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl bg-brand-pale p-3">
          <div className="min-w-0 break-words">
            <p className="font-bold">{booking.cliente}</p>
            <p>{vehicle.patente}{vehicle.modelo ? ` · ${vehicle.modelo}` : ''}</p>
          </div>
          <span className={`rental-calendar-tone rental-calendar-tone--${tone} rounded-full px-2.5 py-1 text-xs font-bold`}>{calendarLabels[tone]}</span>
        </div>
        <dl className="grid gap-3 rounded-xl border border-brand-line p-3 sm:grid-cols-2">
          <div><dt className="text-xs text-brand-muted">Retiro pactado</dt><dd className="font-semibold">{formatRentalDate(booking.retiroAt)}</dd>
            <dd className="break-words text-xs text-brand-muted">{booking.lugarRetiro}</dd></div>
          <div><dt className="text-xs text-brand-muted">Devolución pactada</dt><dd className="font-semibold">{formatRentalDate(booking.devolucionAt)}</dd>
            <dd className="break-words text-xs text-brand-muted">{booking.lugarDevolucion}</dd></div>
          {booking.entregadoAt && <div><dt className="text-xs text-brand-muted">Entrega registrada</dt>
            <dd className="font-semibold">{formatRentalDate(booking.entregadoAt)}</dd></div>}
          {booking.devueltoAt && <div><dt className="text-xs text-brand-muted">Devolución real</dt>
            <dd className="font-semibold">{formatRentalDate(booking.devueltoAt)}</dd></div>}
          <div><dt className="text-xs text-brand-muted">{booking.devueltoAt ? 'Total final' : 'Total reservado'}</dt>
            <dd className="font-bold">{formatClp(booking.total)}</dd>
            {booking.recargo > 0 && <dd className="text-xs text-amber-900">Incluye recargo de {formatClp(booking.recargo)}</dd>}
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <a className="rental-calendar-control" href={`/api${rentalPath}/reservations/${booking.id}/pdf`}
            target="_blank" rel="noopener noreferrer"><FileText className="h-4 w-4" aria-hidden="true" /> Ver PDF</a>
          <button type="button" className="rental-calendar-control" onClick={onContract}>
            <FileCheck2 className="h-4 w-4" aria-hidden="true" /> Abrir contrato
          </button>
        </div>
      </div>
    </FormDialog>
  );
}

export default function RentalCalendar({ search, onContract, filters = {} }: { filters?: RentalListFilters; search: string; onContract: (id: number) => void }) {
  const [params, setParams] = useSearchParams();
  const today = toRentalLocalTime(new Date()).slice(0, 10);
  const currentMonth = today.slice(0, 7);
  const month = rentalCalendarMonthSchema.safeParse(params.get('mes')).data ?? currentMonth;
  const pending = params.get('pendientes') === '1';
  const { estado: filterState, tamano: filterSize, ...calendarFilters } = filters;
  const estado = (['pendiente', 'activo', 'devuelto'] as const).find((state) => state === filterState);
  const tamano = RENTAL_VEHICLE_SIZES.find((size) => size === filterSize);
  const calendar = useRentalCalendar({ ...calendarFilters, estado, tamano, mes: month, pendientes: pending });
  const [selected, setSelected] = useState<{ id: number; fleetId: number } | null>(null);
  const [preview, setPreview] = useState<{ booking: RentalCalendarBooking; anchor: HTMLElement } | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const todayCell = useRef<HTMLDivElement>(null);
  const hasCalendar = Boolean(calendar.data);
  const currentDay = month === currentMonth ? Number(today.slice(8)) : 0;

  const scrollToToday = () => {
    const viewport = scroll.current;
    const cell = todayCell.current;
    if (!viewport || !cell) return;
    const pinned = viewport.querySelector<HTMLElement>('.rental-calendar-head-vehicle');
    viewport.scrollLeft = Math.max(0, cell.offsetLeft - (pinned?.offsetWidth ?? 0) - 2 * cell.offsetWidth);
  };

  useEffect(() => {
    const viewport = scroll.current;
    if (!hasCalendar || !currentDay || !viewport) return;
    scrollToToday();
    if (typeof ResizeObserver === 'undefined') return;
    // Reposition today's column on rotation, ignoring height-only keyboard changes.
    let previousWidth = viewport.clientWidth;
    const observer = new ResizeObserver(() => {
      if (viewport.clientWidth === previousWidth) return;
      previousWidth = viewport.clientWidth;
      scrollToToday();
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [hasCalendar, currentDay, month]);
  useEffect(() => {
    if (!preview) return;
    const hide = () => setPreview(null);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, [preview]);

  const changeMonth = (value: string) => {
    setPreview(null);
    setSelected(null);
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('mes', value);
      return next;
    });
  };
  const step = (amount: -1 | 1) => {
    const value = calendarDay(month, 1);
    value.setUTCMonth(value.getUTCMonth() + amount);
    const next = rentalCalendarMonthSchema.safeParse(value.toISOString().slice(0, 7));
    if (next.success) changeMonth(next.data);
  };
  const setPending = (checked: boolean) => {
    setPreview(null);
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (checked) next.set('pendientes', '1');
      else next.delete('pendientes');
      return next;
    }, { replace: true });
  };
  const days = calendar.data?.dias ?? getDaysInRentalMonth(month);
  const dates = Array.from({ length: days }, (_, i) => {
    const day = i + 1;
    const date = calendarDay(month, day);
    return { day, date, weekend: date.getUTCDay() === 0 || date.getUTCDay() === 6 };
  });
  const query = search.trim().toLocaleLowerCase();
  const vehicles = calendar.data?.vehiculos.filter((vehicle) =>
    [vehicle.patente, vehicle.patente.replace(/[^a-z\d]/gi, ''), vehicle.modelo]
      .join(' ').toLocaleLowerCase().includes(query),
  ) ?? [];
  const bookingsByVehicle = new Map<number, RentalCalendarBooking[]>();
  for (const booking of calendar.data?.reservas ?? []) {
    const bookings = bookingsByVehicle.get(booking.fleetVehicleId);
    if (bookings) bookings.push(booking); else bookingsByVehicle.set(booking.fleetVehicleId, [booking]);
  }
  const activeBooking = selected && bookingsByVehicle.get(selected.fleetId)?.find(({ id }) => id === selected.id);
  const activeVehicle = selected && calendar.data?.vehiculos.find(({ id }) => id === selected.fleetId);
  const previewRect = preview?.anchor.getBoundingClientRect();
  const previewWidth = Math.min(270, Math.max(160, window.innerWidth - 24));

  return (
    <div className="rac-calendar grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="rental-calendar-control" aria-label="Mes anterior" onClick={() => step(-1)}>
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          </button>
          <h2 className="min-w-36 text-center text-base font-bold capitalize text-brand-primaryInk" aria-live="polite">{monthLabel.format(calendarDay(month, 1))}</h2>
          <button type="button" className="rental-calendar-control" aria-label="Mes siguiente" onClick={() => step(1)}>
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </button>
          <button type="button" className="rental-calendar-control" onClick={() => {
            if (month !== currentMonth) changeMonth(currentMonth); else scrollToToday();
          }}>Hoy</button>
        </div>
        <label className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-brand-primaryInk">
          <input type="checkbox" checked={pending} className="h-4 w-4 accent-brand-primary"
            onChange={(event) => setPending(event.target.checked)} /> Mostrar pendientes
        </label>
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold text-brand-muted" aria-label="Estados del calendario">
        {(Object.keys(calendarLabels) as CalendarTone[]).filter((tone) => tone !== 'pendiente' || pending)
          .map((tone) => <li key={tone} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`rental-calendar-tone rental-calendar-tone--${tone} h-2.5 w-2.5 rounded-sm`} />
            {calendarLabels[tone]}
          </li>)}
      </ul>
      {calendar.isError && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-line bg-white p-3 text-sm">
        <p role="alert">{getApiErrorMessage(calendar.error, 'No se pudo cargar el calendario.')}</p>
        <button type="button" className="rental-calendar-control" onClick={() => { void calendar.refetch(); }}>Reintentar</button>
      </div>}
      {calendar.isPending ? <div role="status" aria-label="Cargando calendario" className="grid gap-2">
        {[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-white" />)}
      </div> : calendar.data && vehicles.length > 0 ? (
        <div ref={scroll} className="rental-calendar-scroll" role="region" tabIndex={0} aria-label="Calendario mensual por vehículo">
          <div className="rental-calendar-grid" style={{ '--rental-days': days } as CSSProperties}>
            <div className="rental-calendar-line rental-calendar-head">
              <div className="rental-calendar-head-vehicle">Vehículo</div>
              {dates.map(({ day, date, weekend }) => (
                <div key={day} ref={day === currentDay ? todayCell : undefined}
                  className={`rental-calendar-day${weekend ? ' is-weekend' : ''}${day === currentDay ? ' is-today' : ''}`}
                  aria-current={day === currentDay ? 'date' : undefined}>
                  <span>{weekdayShort.format(date)}</span><strong>{day}</strong>
                </div>
              ))}
            </div>
            {vehicles.map((vehicle) => {
              const blocks = layoutBookings(bookingsByVehicle.get(vehicle.id) ?? [], month, days);
              const height = Math.max(58, 12 + (Math.max(0, ...blocks.map(({ lane }) => lane)) + 1) * 44);
              return (
                <div className="rental-calendar-line rental-calendar-row" key={vehicle.id} style={{ minHeight: height }}>
                  <div className="rental-calendar-vehicle">
                    <strong>{vehicle.patente}</strong>
                    {vehicle.modelo && <span title={vehicle.modelo}>{vehicle.modelo}</span>}
                    {!vehicle.disponibleEnFlota && <span>Inactivo en Flota</span>}
                  </div>
                  <div className="rental-calendar-track">
                    <div className="rental-calendar-cells" aria-hidden="true">
                      {dates.map(({ day, weekend }) => <span key={day}
                        className={`${weekend ? 'is-weekend' : ''} ${day === currentDay ? 'is-today' : ''}`} />)}
                    </div>
                    {blocks.map(({ booking, start, end, lane }) => {
                      const tone = toneFor(booking);
                      const label = `${booking.codigo} · ${vehicle.patente} · ${booking.cliente} · ${calendarLabels[tone]}`;
                      return <button key={booking.id} type="button"
                        className={`rental-calendar-bar rental-calendar-tone rental-calendar-tone--${tone}`}
                        style={{ left: `${start / days * 100}%`, width: `${(end - start) / days * 100}%`, top: 6 + lane * 44 }}
                        aria-label={label} aria-describedby={preview?.booking.id === booking.id ? 'rental-calendar-preview' : undefined}
                        onPointerEnter={(event) => {
                          if (event.pointerType !== 'touch') setPreview({ booking, anchor: event.currentTarget });
                        }} onPointerLeave={() => setPreview(null)}
                        onFocus={(event) => setPreview({ booking, anchor: event.currentTarget })} onBlur={() => setPreview(null)}
                        onClick={() => { setPreview(null); setSelected({ id: booking.id, fleetId: vehicle.id }); }}>
                        <strong>{booking.codigo}</strong><span>{booking.cliente}</span>
                      </button>;
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : calendar.data && (
        <p className="rounded-xl border border-brand-line bg-white p-6 text-center text-sm text-brand-muted">
          {query ? 'Sin vehículos para esta búsqueda' : 'No hay vehículos en el calendario'}
        </p>
      )}
      {preview && previewRect && createPortal(
        <div id="rental-calendar-preview" role="tooltip" className="rental-calendar-tooltip" style={{
          width: previewWidth, left: Math.min(Math.max(8, previewRect.left), window.innerWidth - previewWidth - 8),
          ...(previewRect.bottom + 122 < window.innerHeight
            ? { top: previewRect.bottom + 6 }
            : { bottom: window.innerHeight - previewRect.top + 6 }),
        }}>
          <strong>{preview.booking.codigo} · {calendarLabels[toneFor(preview.booking)]}</strong>
          <span>{preview.booking.cliente}</span>
          <span>{formatRentalDate(preview.booking.retiroAt)} → {formatRentalDate(preview.booking.devueltoAt ?? preview.booking.devolucionAt)}</span>
        </div>, document.body,
      )}
      {activeBooking && activeVehicle && <CalendarBookingDialog booking={activeBooking} vehicle={activeVehicle}
        onClose={() => setSelected(null)} onContract={() => { setSelected(null); onContract(activeBooking.id); }} />}
    </div>
  );
}
