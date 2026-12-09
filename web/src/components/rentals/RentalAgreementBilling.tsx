import { toRentalLocalTime } from '@unithor/shared';
import { Timer } from 'lucide-react';
import { useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import RentalAgreementSimulationDialog from './RentalAgreementSimulationDialog';
import {
  agreementCard, AgreementDownload, AgreementError, agreementField, agreementFile, agreementFileTypes, useAgreementWrite,
} from './RentalAgreementControls';
import {
  agreementPaymentMethods, registerRentalAgreementInvoice, registerRentalAgreementPayment, useRentalAgreementBilling,
} from '../../hooks/useRentalAgreements';
import { formatClp, formatDate } from '../../lib/formatters';
import { useAuthStore } from '../../stores/auth.store';
import CurrencyInput from '../common/CurrencyInput';

import type { AgreementBillingPeriod } from '../../hooks/useRentalAgreements';

interface PeriodProps {
  clientId: number;
  period: AgreementBillingPeriod;
  today: string;
}

const billingStateLabels: Record<AgreementBillingPeriod['estado'], string> = {
  pendiente: 'Pendiente',
  facturado: 'Facturado',
  parcial: 'Pago parcial',
  pagado: 'Pagado',
  anulado: 'Anulado',
};

function InvoiceForm({ clientId, period, today, onDone }: PeriodProps & { onDone: () => void }) {
  const [folio, setFolio] = useState(period.factura?.folio ?? '');
  const [fecha, setFecha] = useState(period.factura?.fecha ?? '');
  const [file, setFile] = useState<File>();
  const requiresFile = Boolean(period.factura);
  const invalidFile = file && file.type !== 'application/pdf' && (file.type !== '' || !/\.pdf$/i.test(file.name));
  const valid = Boolean(folio.trim() && fecha >= period.facturarAt && fecha <= today && (!requiresFile || file) && !invalidFile);
  const save = useAgreementWrite(() => registerRentalAgreementInvoice(clientId, period.id, folio.trim(), fecha, file));

  return <form onSubmit={(event) => {
    event.preventDefault();
    if (save.isPending || !valid) return;
    save.mutate(undefined, { onSuccess: onDone });
  }}>
    <fieldset disabled={save.isPending} className="grid min-w-0 gap-3 rounded-xl bg-brand-pale p-3 sm:grid-cols-2">
      <label className={agreementField}>Folio<input className={rentalInput} maxLength={100} required readOnly={requiresFile}
        value={folio} onChange={(event) => setFolio(event.target.value)} /></label>
      <label className={agreementField}>Fecha de factura<input className={rentalInput} type="date" required readOnly={requiresFile}
        min={period.facturarAt} max={today}
        value={fecha} onChange={(event) => setFecha(event.target.value)} /></label>
      <label className={`${agreementField} sm:col-span-2`}>{requiresFile ? 'Factura (PDF)' : 'Factura (PDF, opcional)'}
        <input className={agreementFile} type="file" accept="application/pdf" required={requiresFile}
          aria-invalid={invalidFile} onChange={(event) => setFile(event.target.files?.[0])} />
      </label>
      {invalidFile && <p role="alert" className="text-sm text-red-800 sm:col-span-2">Selecciona una factura en PDF.</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button className="insights-primary" type="submit" disabled={!valid}>{save.isPending ? 'Guardando…' : 'Guardar factura'}</button>
        <button className="insights-secondary" type="button" onClick={onDone}>Cancelar</button>
      </div>
      <AgreementError error={save.error} />
    </fieldset>
  </form>;
}

function PaymentForm({ clientId, period, today, invoiceDate, onDone }: PeriodProps & { invoiceDate: string; onDone: () => void }) {
  const [monto, setMonto] = useState('');
  const [fecha, setFecha] = useState('');
  const [metodo, setMetodo] = useState('transferencia');
  const [referencia, setReferencia] = useState('');
  const [file, setFile] = useState<File>();
  const attempt = useRef<{ payload: string; file: File; requestId: string }>();
  const amount = Number(monto);
  const validAmount = Number.isSafeInteger(amount) && amount > 0 && amount <= period.saldo;
  const valid = validAmount && fecha >= invoiceDate && fecha <= today && Boolean(referencia.trim() && file);
  const save = useAgreementWrite(() => {
    if (!file) throw new Error('Falta el comprobante');
    const fields = { monto: String(amount), fecha, metodo, referencia: referencia.trim() };
    const payload = JSON.stringify(fields);
    if (attempt.current?.payload !== payload || attempt.current.file !== file) {
      attempt.current = { payload, file, requestId: crypto.randomUUID() };
    }
    return registerRentalAgreementPayment(clientId, period.id, { ...fields, requestId: attempt.current.requestId }, file);
  });

  return <form onSubmit={(event) => {
    event.preventDefault();
    if (!valid || save.isPending) return;
    save.mutate(undefined, { onSuccess: onDone });
  }}>
    <fieldset disabled={save.isPending} className="grid min-w-0 gap-3 rounded-xl bg-brand-pale p-3 sm:grid-cols-2">
      <label className={agreementField}>Monto del pago<CurrencyInput className={rentalInput} value={monto} onChange={setMonto} /></label>
      <label className={agreementField}>Fecha de pago<input className={rentalInput} type="date" required
        min={invoiceDate} max={today} value={fecha} onChange={(event) => setFecha(event.target.value)} /></label>
      <label className={agreementField}>Método de pago<select className={rentalInput} value={metodo} onChange={(event) => setMetodo(event.target.value)}>
        {Object.entries(agreementPaymentMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className={agreementField}>Referencia<input className={rentalInput} required maxLength={100} value={referencia}
        onChange={(event) => setReferencia(event.target.value)} /></label>
      <label className={`${agreementField} sm:col-span-2`}>Comprobante de pago (PDF o foto)
        <input className={agreementFile} type="file" required accept={agreementFileTypes} onChange={(event) => setFile(event.target.files?.[0])} />
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button className="insights-primary" type="submit" disabled={!valid}>{save.isPending ? 'Registrando…' : 'Guardar pago'}</button>
        <button className="insights-secondary" type="button" onClick={onDone}>Cancelar</button>
      </div>
      <AgreementError error={save.error} />
    </fieldset>
  </form>;
}

function BillingPeriod({ clientId, period, today, canWrite }: PeriodProps & { canWrite: boolean }) {
  const [form, setForm] = useState<'invoice' | 'payment' | null>(null);
  const { factura, pagos } = period;
  const openForBilling = canWrite && period.estado !== 'anulado' && Boolean(period.entregadoAt);
  const invoiceDate = factura?.fecha;
  const canInvoice = openForBilling && today >= period.facturarAt && !factura?.archivoUrl;
  const canPay = openForBilling && period.saldo > 0 && Boolean(invoiceDate && invoiceDate <= today);
  return <article className="grid gap-3 rounded-xl border border-brand-line p-3">
    <header className="flex flex-wrap items-center justify-between gap-2 text-brand-primaryInk">
      <div>
        <h4 className="font-bold">{formatDate(period.desde)} al {formatDate(period.hasta)}</h4>
        <p className="text-xs text-brand-muted">Reserva #{period.reservationId} · Facturar el {formatDate(period.facturarAt)}</p>
      </div>
      <span className="rounded-full bg-brand-pale px-2 py-1 text-xs font-semibold">{billingStateLabels[period.estado]}</span>
    </header>
    <dl className="grid grid-cols-3 gap-2 rounded-xl bg-brand-pale p-3 text-sm text-brand-primaryInk">
      <div><dt>Total</dt><dd className="font-bold">{formatClp(period.monto)}</dd></div>
      <div><dt>Pagado</dt><dd className="font-bold">{formatClp(period.pagado)}</dd></div>
      <div><dt>Saldo</dt><dd className="font-bold">{formatClp(period.saldo)}</dd></div>
    </dl>
    <div className="flex flex-wrap items-start justify-between gap-2 text-sm text-brand-primaryInk">
      <p>{factura ? <>Factura {factura.folio} · {formatDate(factura.fecha)}</> : 'Sin factura registrada'}</p>
      {factura?.archivoUrl && <AgreementDownload path={factura.archivoUrl}
        filename={`Factura ${factura.folio}`} label="Descargar factura" />}
    </div>
    {canWrite && period.estado !== 'anulado' && !period.entregadoAt && <p className="text-sm text-brand-muted">
      La facturación y los pagos se habilitan después de confirmar la entrega del vehículo.
    </p>}
    <div className="grid gap-2 text-sm text-brand-primaryInk">
      <h5 className="font-semibold">Pagos</h5>
      {pagos.length ? <ul className="divide-y divide-brand-line">
        {pagos.map((pago) => <li key={pago.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
          <div className="min-w-0 break-words">
            <strong>{formatClp(pago.monto)}</strong>
            <p>{formatDate(pago.fecha)} · {agreementPaymentMethods[pago.metodo]}{pago.referencia && ` · ${pago.referencia}`}</p>
          </div>
          <AgreementDownload path={pago.comprobanteUrl}
            filename={`Pago ${pago.id}`} label="Descargar comprobante" />
        </li>)}
      </ul> : <p className="text-brand-muted">Sin pagos registrados.</p>}
    </div>
    {(canInvoice || canPay) && !form && <div className="flex flex-wrap gap-2">
      {canInvoice && <button type="button" className="insights-secondary" onClick={() => setForm('invoice')}>{factura ? 'Adjuntar factura' : 'Registrar factura'}</button>}
      {canPay && <button type="button" className="insights-secondary" onClick={() => setForm('payment')}>Registrar pago</button>}
    </div>}
    {canInvoice && form === 'invoice' && <InvoiceForm clientId={clientId} period={period} today={today} onDone={() => setForm(null)} />}
    {canPay && invoiceDate && form === 'payment' && <PaymentForm clientId={clientId} period={period} today={today}
      invoiceDate={invoiceDate} onDone={() => setForm(null)} />}
  </article>;
}

export default function RentalAgreementBilling({ clientId, companyName, canWrite }: { clientId: number; companyName: string; canWrite: boolean }) {
  const billing = useRentalAgreementBilling(clientId);
  const role = useAuthStore((state) => state.user?.role);
  const canSimulate = role === 'admin' || role === 'desarrollador';
  const [simulating, setSimulating] = useState(false);
  const today = toRentalLocalTime(new Date()).slice(0, 10);
  return <section aria-label="Facturación y pagos mensuales" className={agreementCard}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold text-brand-primaryInk">Facturación y pagos mensuales</h3>
      {canSimulate && <button type="button" className="insights-secondary" disabled={!billing.data?.length} onClick={() => setSimulating(true)}>
        <Timer aria-hidden="true" /> Simular fechas
      </button>}
    </header>
    {billing.isPending && <p role="status" className="text-sm text-brand-muted">Cargando períodos…</p>}
    <AgreementError error={billing.error} onRetry={() => { void billing.refetch(); }} />
    {billing.data?.length === 0 && <p className="text-sm text-brand-muted">Aún no hay períodos de facturación.</p>}
    {billing.data?.map((period) => <BillingPeriod key={period.id} clientId={clientId} period={period} today={today} canWrite={canWrite} />)}
    {canSimulate && simulating && billing.data?.length ? <RentalAgreementSimulationDialog companyName={companyName}
      periods={billing.data} today={today} onClose={() => setSimulating(false)} /> : null}
  </section>;
}
