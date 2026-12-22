import { fromRentalLocalTime, getRentalPayableTotal, toRentalLocalTime } from '@unithor/shared';
import { useEffect, useRef, useState } from 'react';

import { rentalInput } from './rental-style';
import RentalDateTimeField from './RentalDateTimeField';
import {
  addRentalContractCharge, addRentalContractPayment, extendRentalContract, finalizeRentalContract,
  releaseRentalContractGuarantee, waiveRentalContractDelay,
} from '../../hooks/useRentalContracts';
import { formatRentalDate } from '../../hooks/useRentals';
import { formatClp } from '../../lib/formatters';
import CurrencyInput from '../common/CurrencyInput';

import type { ContractActionResult, ContractDetail, ContractPayment } from '../../hooks/useRentalContracts';

const field = 'grid min-w-0 gap-1 text-sm font-semibold text-brand-primaryInk';
const button = 'insights-secondary justify-self-start disabled:opacity-50';
type Action = (label: string, action: () => Promise<ContractActionResult>) => Promise<boolean>;
const validAmount = (value: string) => value !== '' && Number.isSafeInteger(Number(value)) && Number(value) > 0 && Number(value) <= 999_999_999;

/** One key per submitted payload: a network retry reuses the original operation. */
function useRequestId() {
  const current = useRef<{ payload: string; id: string }>();
  return {
    get: (payload: unknown) => {
      const key = JSON.stringify(payload);
      if (current.current?.payload !== key) current.current = { payload: key, id: crypto.randomUUID() };
      return current.current.id;
    },
    reset: () => { current.current = undefined; },
  };
}

export default function ContractSettlementPanel({ detail, canEdit, admin, disabled, onAction, onDirtyChange }: {
  detail: ContractDetail; canEdit: boolean; admin: boolean; disabled: boolean;
  onAction: Action; onDirtyChange: (dirty: boolean) => void;
}) {
  const [payment, setPayment] = useState({ monto: '', metodo: 'efectivo' as ContractPayment['metodo'], referencia: '', notas: '' });
  const [charge, setCharge] = useState({ nombre: '', monto: '' });
  const [extension, setExtension] = useState({ devolucion: '', motivo: '' });
  const [release, setRelease] = useState('');
  const [waiver, setWaiver] = useState('');
  const paymentId = useRequestId(); const chargeId = useRequestId(); const extensionId = useRequestId();
  const dirty = Boolean(payment.monto || payment.referencia || payment.notas || payment.metodo !== 'efectivo' || charge.nombre || charge.monto || extension.devolucion || extension.motivo || release || waiver);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  const { reserva, balance } = detail;
  const agreement = detail.tipo === 'convenio';
  const signed = detail.estado === 'activo' || detail.estado === 'devuelto_por_cobrar';
  const editable = canEdit && signed;
  const returned = Boolean(reserva.devueltoAt);
  const guaranteeReleased = detail.garantia?.estado === 'liberada';
  const releaseCancelled = canEdit && detail.estado === 'anulado' && !reserva.entregadoAt && detail.garantia?.estado === 'retenida';
  const canFinalize = editable && returned && Boolean(balance && balance.saldo === 0 && balance.pagado >= balance.total) && guaranteeReleased;
  const extensionEnd = fromRentalLocalTime(extension.devolucion);
  const extensionError = !extension.devolucion ? '' : !extensionEnd ? 'Indica una fecha y hora válida en Chile.'
    : extensionEnd.getTime() <= Date.parse(reserva.devolucionAt) ? 'La nueva devolución debe ser posterior a la pactada.' : '';
  const validExtension = Boolean(extensionEnd && !extensionError && extension.motivo.trim());
  const id = reserva.id;
  return <section aria-label="Liquidación del contrato" className="grid min-w-0 gap-4 border-t border-brand-line pt-4">
    <h3 className="font-bold text-brand-primaryInk">Liquidación</h3>
    <dl className="grid grid-cols-2 gap-3 rounded-xl bg-brand-pale p-4 text-sm text-brand-primaryInk sm:grid-cols-4">
      {([['Total', balance?.total ?? getRentalPayableTotal(reserva.detalle)], ...(agreement ? [] : [['Depósito aplicado', balance?.depositoAplicado ?? 0] as const]),
        ['Pagado', balance?.pagado ?? 0], ['Saldo', balance?.saldo ?? getRentalPayableTotal(reserva.detalle)]] as const).map(([label, value]) => <div key={label}>
        <dt className="text-xs">{label}</dt><dd className="font-bold">{formatClp(value)}</dd>
      </div>)}
      {Number(balance?.aFavor) > 0 && <div><dt className="text-xs">Saldo a favor</dt><dd className="font-bold">{formatClp(balance!.aFavor!)}</dd></div>}
    </dl>
    {Boolean(balance?.pagos.length) && <ul aria-label="Pagos del contrato" className="grid gap-2 text-sm text-brand-primaryInk">
      {balance?.pagos.map((entry) => <li key={entry.id} className="flex flex-wrap justify-between gap-2 rounded-xl border border-brand-line p-3">
        <span>{({ efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta' } as const)[entry.metodo]}{entry.referencia ? ` · ${entry.referencia}` : ''}</span>
        <strong>{formatClp(entry.monto)}</strong>
      </li>)}
    </ul>}
    {Boolean(balance?.cargos.length) && <ul aria-label="Cargos del contrato" className="grid gap-2 text-sm text-brand-primaryInk">
      {balance?.cargos.map((entry) => <li key={entry.id} className="flex flex-wrap justify-between gap-2 rounded-xl border border-brand-line p-3">
        <span>{entry.nombre}</span><strong>{formatClp(entry.monto)}</strong>
      </li>)}
    </ul>}
    {editable && <fieldset disabled={disabled} className="grid min-w-0 gap-4">
      {agreement && <p className="text-sm text-brand-muted">Registra las mensualidades y sus comprobantes en Convenios.</p>}
      {returned && <div className="grid gap-3 rounded-xl border border-brand-line p-3">
        <h4 className="font-semibold text-brand-primaryInk">{agreement ? 'Pagar cargos de cierre' : 'Registrar pago'}</h4>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={field} htmlFor="contract-payment-amount">Monto del pago<CurrencyInput id="contract-payment-amount" className={rentalInput}
            value={payment.monto} onChange={(monto) => setPayment({ ...payment, monto })} /></label>
          <label className={field}>Método de pago<select className={rentalInput} value={payment.metodo}
            onChange={(event) => setPayment({ ...payment, metodo: event.target.value as ContractPayment['metodo'] })}>
            <option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="tarjeta">Tarjeta</option>
          </select></label>
          <label className={field}>Referencia del pago<input maxLength={100} className={rentalInput} value={payment.referencia}
            onChange={(event) => setPayment({ ...payment, referencia: event.target.value })} /></label>
          <label className={field}>Notas del pago<input maxLength={500} className={rentalInput} value={payment.notas}
            onChange={(event) => setPayment({ ...payment, notas: event.target.value })} /></label>
        </div>
        <button type="button" className={button} disabled={!validAmount(payment.monto) || !balance || Number(payment.monto) > balance.saldo} onClick={async () => {
          const payload = { monto: Number(payment.monto), metodo: payment.metodo, referencia: payment.referencia.trim(), notas: payment.notas.trim() };
          if (await onAction('Registrando pago…', () => addRentalContractPayment(id, { ...payload, requestId: paymentId.get(payload) }))) {
            paymentId.reset(); setPayment({ monto: '', metodo: 'efectivo', referencia: '', notas: '' });
          }
        }}>Registrar pago</button>
      </div>}
      <div className="grid gap-3 rounded-xl border border-brand-line p-3">
        <h4 className="font-semibold text-brand-primaryInk">Agregar cargo</h4>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={field}>Nombre del cargo<input maxLength={180} className={rentalInput} value={charge.nombre}
            onChange={(event) => setCharge({ ...charge, nombre: event.target.value })} /></label>
          <label className={field} htmlFor="contract-charge-amount">Monto del cargo<CurrencyInput id="contract-charge-amount" className={rentalInput}
            value={charge.monto} onChange={(monto) => setCharge({ ...charge, monto })} /></label>
        </div>
        <button type="button" className={button} disabled={!charge.nombre.trim() || !validAmount(charge.monto)} onClick={async () => {
          const payload = { nombre: charge.nombre.trim(), monto: Number(charge.monto) };
          if (await onAction('Agregando cargo…', () => addRentalContractCharge(id, { ...payload, requestId: chargeId.get(payload) }))) {
            chargeId.reset(); setCharge({ nombre: '', monto: '' });
          }
        }}>Agregar cargo</button>
      </div>
      {!returned && !agreement && <div className="grid gap-3 rounded-xl border border-brand-line p-3">
        <h4 className="font-semibold text-brand-primaryInk">Extender arriendo</h4>
        <div className="grid items-start gap-2 sm:grid-cols-2">
          <RentalDateTimeField label="Nueva devolución" value={extension.devolucion} error={extensionError}
            min={toRentalLocalTime(new Date(reserva.devolucionAt))} onChange={(devolucion) => setExtension({ ...extension, devolucion })} />
          <label className={field}>Motivo de extensión<input maxLength={500} className={rentalInput} value={extension.motivo}
            onChange={(event) => setExtension({ ...extension, motivo: event.target.value })} /></label>
        </div>
        <button type="button" className={button} disabled={!validExtension} onClick={async () => {
          if (!extensionEnd) return;
          const payload = { devolucionAt: extensionEnd.toISOString(), motivo: extension.motivo.trim() };
          if (await onAction('Extendiendo arriendo…', () => extendRentalContract(id, { ...payload, requestId: extensionId.get(payload) }))) {
            extensionId.reset(); setExtension({ devolucion: '', motivo: '' });
          }
        }}>Extender arriendo</button>
      </div>}
      {admin && returned && Number(reserva.cierreDevolucion?.recargo) > 0 && !reserva.cierreDevolucion?.exoneracion && <div className="grid gap-2 rounded-xl border border-brand-line p-3">
        <label className={field}>Motivo de condonación<input maxLength={500} className={rentalInput} value={waiver}
          onChange={(event) => setWaiver(event.target.value)} /></label>
        <button type="button" className={button} disabled={!waiver.trim()} onClick={async () => {
          if (await onAction('Condonando atraso…', () => waiveRentalContractDelay(id, waiver.trim()))) setWaiver('');
        }}>Condonar atraso</button>
      </div>}
      {guaranteeReleased && <p className="text-sm text-brand-primaryInk">Garantía liberada{detail.garantia?.liberadaAt ? ` · ${formatRentalDate(detail.garantia.liberadaAt)}` : ''}
        {detail.garantia?.referenciaLiberacion ? ` · ${detail.garantia.referenciaLiberacion}` : ''}</p>}
    </fieldset>}
    {editable && returned && <button type="button" className="insights-primary justify-self-start disabled:opacity-50" disabled={disabled || !canFinalize || dirty}
      onClick={() => { void onAction('Finalizando contrato…', () => finalizeRentalContract(id, detail.revision)); }}>Finalizar contrato</button>}
    {(releaseCancelled || editable && returned && detail.garantia?.estado === 'retenida') && <fieldset disabled={disabled} className="grid min-w-0 gap-2 rounded-xl border border-brand-line p-3">
        <label className={field}>Referencia de liberación<input maxLength={100} className={rentalInput} value={release}
          onChange={(event) => setRelease(event.target.value)} /></label>
        <button type="button" className={button} disabled={!release.trim() || !releaseCancelled && (!balance || balance.saldo !== 0)} onClick={async () => {
          if (await onAction('Liberando garantía…', () => releaseRentalContractGuarantee(id, detail.revision, release.trim()))) setRelease('');
        }}>Liberar garantía</button>
    </fieldset>}
  </section>;
}
