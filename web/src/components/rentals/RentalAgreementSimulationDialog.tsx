import { Timer } from 'lucide-react';
import { useState } from 'react';

import { rentalInput } from './rental-style';
import { agreementField } from './RentalAgreementControls';
import { formatClp, formatDate } from '../../lib/formatters';
import FormDialog from '../common/FormDialog';

import type { AgreementBillingPeriod } from '../../hooks/useRentalAgreements';

function periodStatus(period: AgreementBillingPeriod, date: string) {
  if (period.estado === 'anulado') return { label: 'Anulada', ready: false };
  if (period.facturarAt > date) return { label: 'Todavía no vence', ready: false };
  if (period.estado === 'pagado') return { label: 'Pagada', ready: false };
  if (period.factura) return { label: period.pagado ? 'Pago parcial' : 'Facturada', ready: false };
  if (!period.entregadoAt) return { label: 'Vencida · Falta confirmar entrega', ready: false };
  return { label: 'Vencida · Lista para facturar', ready: true };
}

export default function RentalAgreementSimulationDialog({ companyName, periods, today, onClose }: {
  companyName: string;
  periods: readonly AgreementBillingPeriod[];
  today: string;
  onClose: () => void;
}) {
  const [date, setDate] = useState(today);
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today;
  const next = periods.filter(({ estado, factura, facturarAt }) => estado !== 'anulado' && estado !== 'pagado' && !factura && facturarAt > today)
    .map(({ facturarAt }) => facturarAt).sort()[0];
  const rows = validDate ? periods.map((period) => ({ period, ...periodStatus(period, date) })) : [];
  const ready = rows.filter((row) => row.ready);
  const total = ready.reduce((sum, { period }) => sum + period.saldo, 0);

  return <FormDialog id="rental-agreement-simulation" title="Simular mensualidades" code={companyName}
    headerVariant="brand" headerIcon={<Timer aria-hidden="true" />}
    className="rental-dialog !w-[720px]" dirty={false} pending={false} scrollBody hideSubmit
    submitLabel="" statusText="Simulación. Los datos reales siguen intactos."
    onClose={onClose} onSubmit={(event) => event.preventDefault()}>
    <div className="grid min-w-0 gap-4 text-sm text-brand-primaryInk">
      <div className="flex flex-wrap items-end gap-2">
        <label className={agreementField}>Fecha simulada (Chile)
          <input type="date" className={rentalInput} value={date} min={today} required
            onChange={(event) => setDate(event.target.value)} />
        </label>
        {next && <button type="button" className="reception-secondary-button"
          onClick={() => setDate(next)}>Próximo vencimiento</button>}
      </div>
      {validDate ? <>
        <p aria-live="polite" className="rounded-xl bg-brand-pale p-3">
          <strong>{ready.length}</strong> {ready.length === 1 ? 'mensualidad lista' : 'mensualidades listas'} para facturar · <strong>{formatClp(total)}</strong>
        </p>
        <ul aria-label="Estado de mensualidades en la fecha simulada" className="divide-y divide-brand-line rounded-xl border border-brand-line px-3">
          {rows.map(({ period, label, ready: isReady }) => <li key={period.id}
            className="flex flex-wrap items-center justify-between gap-2 py-3">
            <div>
              <p className="font-semibold">{formatDate(period.desde)} al {formatDate(period.hasta)}</p>
              <p className="text-xs text-brand-muted">Reserva #{period.reservationId} · Facturar el {formatDate(period.facturarAt)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-1 text-xs font-semibold ${isReady ? 'bg-amber-100 text-amber-900' : 'bg-brand-pale'}`}>{label}</span>
              <strong>{formatClp(period.saldo)}</strong>
            </div>
          </li>)}
        </ul>
      </> : <p role="status" className="text-brand-muted">Elige la fecha de hoy o una fecha futura.</p>}
    </div>
  </FormDialog>;
}
