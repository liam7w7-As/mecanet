import { QUOTATION_BANK_ACCOUNTS, QUOTATION_BANK_RECIPIENT, QUOTATION_PAYMENT_LABELS, formatChilePatente, getQuotationTaxBreakdown } from '@unithor/shared';

import { catalogProductImageFileUrl } from '../../hooks/useCatalogProductImages';
import { groupDocumentItems } from '../../lib/document-divisions';
import { formatClp, formatDate, formatDateTime } from '../../lib/formatters';
import { QUOTATION_SHEET_STYLE } from '../../lib/quotation-paper';
import { useCompanyBranding } from '../common/BrandingContext';
import BrandLogo from '../common/BrandLogo';

import './quotation-document.css';

import type { Quotation, QuotationItem } from '../../types/entities';

type Division = NonNullable<QuotationItem['division']>;
type DocumentRow =
  | { kind: 'division'; division: Division; label: string; continued: boolean }
  | { kind: 'item'; item: QuotationItem; number: number }
  | { kind: 'subtotal'; division: Division; subtotal: number };
type DocumentPage = { items: QuotationItem[]; rows: DocumentRow[]; offset: number; notes: string; summary: boolean; notesOnly?: boolean };

const wrapNoteLines = (text: string): string[] => text.split('\n').flatMap((line) => {
  const lines: string[] = [];
  let rest = line;
  while (rest.length > 95) {
    const boundary = rest.lastIndexOf(' ', 95);
    const end = boundary > 0 ? boundary + 1 : 95;
    lines.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  lines.push(rest);
  return lines;
});

// Bound the content of each physical sheet instead of shrinking a long quote onto one page.
export function getQuotationDocumentPages(quotation: Quotation): DocumentPage[] {
  const divisions = groupDocumentItems(quotation.items ?? [], (item) => Number(item.subtotal));
  const grouped = divisions.length > 1;
  const blocks = divisions.flatMap((group) => group.lines.map(({ item }, index) => ({
    item, division: group.division, label: group.label, first: index === 0,
    subtotal: grouped && index === group.lines.length - 1 ? group.subtotal : undefined,
  })));
  const emptyPage = (): DocumentPage => ({ items: [], rows: [], offset: 0, notes: '', summary: false });
  const estimateRowHeight = (item: QuotationItem) => {
    const lines = (text: string, width: number) => text.split('\n')
      .reduce((count, line) => count + Math.max(1, Math.ceil(line.length / width)), 0);
    const details = pricingDetail(item);
    const description = lines(item.descripcion, 52) + (details ? lines(details, 60) : 0);
    const code = lines(item.catalogItem?.codigo ?? '', 6);
    return 4 + Math.max(description, code) * 16;
  };

  // Reserve the final sheet for conditions, totals and banks. Count division
  // headers/subtotals as well as items, keeping each subtotal with its last line.
  let summaryStart = blocks.length;
  const summaryCapacity = quotation.notas ? 375 : 490;
  let finalHeight = 0;
  let nextDivision: Division | undefined;
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    const needed = estimateRowHeight(block.item) + (block.subtotal !== undefined ? 24 : 0)
      + (grouped && block.division !== nextDivision ? 24 : 0);
    if (finalHeight + needed > summaryCapacity) break;
    finalHeight += needed;
    summaryStart = index;
    nextDivision = block.division;
  }

  const pages: DocumentPage[] = [];
  let page = emptyPage();
  let height = 0;
  let currentDivision: Division | undefined;
  for (const [index, block] of blocks.entries()) {
    const rowHeight = estimateRowHeight(block.item) + (block.subtotal !== undefined ? 24 : 0);
    // Fill the first sheet even when the whole quote is just one row too tall.
    const capacity = index >= summaryStart ? summaryCapacity : 620;
    if (page.items.length && height + rowHeight
      + (grouped && currentDivision !== block.division ? 24 : 0) > capacity) {
      pages.push(page);
      page = emptyPage();
      height = 0;
      currentDivision = undefined;
    }
    if (!page.items.length) page.offset = index;
    if (grouped && currentDivision !== block.division) {
      page.rows.push({ kind: 'division', division: block.division, label: block.label, continued: !block.first });
      height += 24;
      currentDivision = block.division;
    }
    page.items.push(block.item);
    page.rows.push({ kind: 'item', item: block.item, number: index + 1 });
    if (block.subtotal !== undefined) page.rows.push({ kind: 'subtotal', division: block.division, subtotal: block.subtotal });
    height += rowHeight;
  }
  if (height > summaryCapacity) {
    pages.push(page);
    page = emptyPage();
  }
  page.summary = true;
  const notes = wrapNoteLines(quotation.notas ?? '');
  page.notes = notes.slice(0, 6).join('\n');
  pages.push(page);
  for (let offset = 6; offset < notes.length; offset += 35) {
    pages.push({ ...emptyPage(), notes: notes.slice(offset, offset + 35).join('\n'), notesOnly: true });
  }
  return pages;
}

const discountLabel = (type: Quotation['descuentoTipo'], value: number | undefined) =>
  type === 'porcentaje' ? `${Number(value ?? 0).toLocaleString('es-CL')}%` : formatClp(value ?? 0);

function pricingDetail(item: QuotationItem) {
  const pricing = item.dpPricingSnapshot;
  if (!pricing) return '';
  return pricing.lines.map((line) => line.label).join(' + ')
    + (pricing.damageLabel ? ` · Daño ${pricing.damageLabel}` : '');
}

function Field({ label, value, strong }: { label: string; value?: string | null; strong?: boolean }) {
  if (!value) return null;
  return <p className="cot-field"><span>{label}:</span> {strong ? <strong>{value}</strong> : <span>{value}</span>}</p>;
}

function DocumentHeader({ quotation }: { quotation: Quotation }) {
  const company = useCompanyBranding();
  const { client, vehicle, workOrder } = quotation;
  const billing = quotation.billing ?? workOrder?.billing;
  return <>
    <header className="cot-header">
      <BrandLogo className="cot-logo" alt={company.nombreComercial} />
      <div>
        <b>{company.razonSocial}</b>
        {company.rutLine && <p>{company.rutLine}</p>}
        {company.addressLine && <p>{company.addressLine}</p>}
        {company.contactLine && <p>{company.contactLine}</p>}
      </div>
      <div>
        <h1>COTIZACIÓN</h1>
        <b>{quotation.codigo}</b>
        <p>Emisión: {formatDateTime(quotation.createdAt)}</p>
        {workOrder && <p>Según OT: {workOrder.codigo}</p>}
      </div>
    </header>
    <section className="cot-parties">
      <div>
        <h2>DATOS DEL CLIENTE</h2>
        <Field label="Nombre" value={client?.nombre ?? 'Sin cliente asignado'} strong />
        <Field label="RUT" value={client?.rut ?? '-'} />
        <Field label="Teléfono" value={client?.telefono} />
        <Field label="Correo" value={client?.email} />
        <Field label="Dirección" value={client?.direccion} />
      </div>
      <div>
        <h2>DATOS DE FACTURACIÓN</h2>
        <Field label="Nombre" value={billing?.nombre ?? client?.nombre ?? '-'} strong />
        <Field label="RUT" value={billing?.rut ?? client?.rut ?? '-'} />
        <Field label="Correo" value={billing?.email ?? client?.email} />
        <Field label="Dirección" value={billing?.direccion ?? client?.direccion} />
      </div>
      {(vehicle || quotation.dpBodyTypeId || quotation.dpVehicleRef) && <div>
        <h2>DATOS DEL VEHÍCULO</h2>
        {vehicle ? <>
          <Field label="Patente" value={formatChilePatente(vehicle.patente)} strong />
          <Field label="Marca" value={vehicle.marca} />
          <Field label="Modelo" value={vehicle.modelo} />
        </> : <>
          <strong>Patente pendiente</strong>
          <p>{quotation.dpVehicleRef || [quotation.dpBodyTypeId, quotation.dpSizeId].filter(Boolean).join(' · ')}</p>
        </>}
      </div>}
    </section>
  </>;
}

function Amount({ value }: { value: number }) {
  const amount = formatClp(value);
  return <span className={amount.length > 10 ? 'cot-amount cot-compact' : 'cot-amount'}>
    <span>$</span>{amount.replace('$', '')}
  </span>;
}

function ProductRow({ item, number }: { item: QuotationItem; number: number }) {
  const product = item.catalogItem;
  const thumbnail = product?.imagenPrincipal && catalogProductImageFileUrl({
    ...product.imagenPrincipal, catalogItemId: product.id,
  });
  const details = pricingDetail(item);
  return <tr data-document-item className={number % 2 === 0 ? 'cot-shaded' : undefined}>
    <td>{number}</td>
    <td>{thumbnail && <img data-pdf-thumbnail src={thumbnail + '?size=thumbnail'} alt=""
      onError={({ currentTarget }) => { currentTarget.hidden = true; }} />}</td>
    <td>{product?.codigo}</td>
    <td className="cot-description">{item.descripcion}{details && <small>{details}</small>}</td>
    <td>{item.cantidad}</td>
    <td><Amount value={item.precioUnitario} /></td>
    <td>{item.descuentoTipo && Number(item.descuentoValor) > 0 && discountLabel(item.descuentoTipo, item.descuentoValor)}</td>
    <td><b><Amount value={item.subtotal} /></b></td>
  </tr>;
}

function DetailTable({ page }: { page: DocumentPage }) {
  return <table className="cot-lines">
    <colgroup>
      <col style={{ width: 20 }} /><col style={{ width: 26 }} /><col style={{ width: 51 }} />
      <col /><col style={{ width: 37 }} /><col style={{ width: 70 }} />
      <col style={{ width: 65 }} /><col style={{ width: 75 }} />
    </colgroup>
    <thead><tr>
      <th>#</th><th>IMG</th><th>CÓDIGO</th><th className="cot-description">SERVICIO / REPUESTO</th>
      <th>CANT.</th><th>P. UNITARIO</th><th>DESCUENTO</th><th>IMPORTE</th>
    </tr></thead>
    <tbody>
      {page.rows.map((row) => {
        if (row.kind === 'division') return <tr key={row.division} data-document-division={row.division}>
          <th colSpan={8}>{row.label}{row.continued ? ' (continuación)' : ''}</th>
        </tr>;
        if (row.kind === 'subtotal') return <tr key={'subtotal-' + row.division} data-document-subtotal={row.division}>
          <td colSpan={7}>Subtotal {row.division === 'DP' ? 'D&P' : row.division} (neto)</td>
          <td>{formatClp(row.subtotal)}</td>
        </tr>;
        return <ProductRow key={row.number} item={row.item} number={row.number} />;
      })}
      {!page.rows.length && <tr><td colSpan={8}>Sin conceptos registrados</td></tr>}
    </tbody>
  </table>;
}

function PaymentSummary({ quotation }: { quotation: Quotation }) {
  const gross = Number(quotation.subtotal);
  const lineNet = (quotation.items ?? []).reduce((sum, item) => sum + Number(item.subtotal), 0);
  const lineDiscount = Math.max(0, gross - lineNet);
  const net = Math.max(0, Number(quotation.total));
  const generalDiscount = Math.max(0, lineNet - net);
  const { iva, total } = getQuotationTaxBreakdown(net);
  return <div className="cot-summary">
    <div>{generalDiscount > 0 && 'Subtotales por área con descuentos por ítem, antes del descuento general e IVA.'}</div>
    <dl>
      {(lineDiscount > 0 || generalDiscount > 0) && <div><dt>Importe sin descuentos</dt><dd>{formatClp(gross)}</dd></div>}
      {lineDiscount > 0 && <div><dt>Descuentos por ítem</dt><dd>- {formatClp(lineDiscount)}</dd></div>}
      {generalDiscount > 0 && <div>
        <dt>Dto. general{quotation.descuentoTipo === 'porcentaje' ? ` (${discountLabel(quotation.descuentoTipo, quotation.descuentoValor)})` : ''}</dt>
        <dd>- {formatClp(generalDiscount)}</dd>
      </div>}
      <div><dt>Subtotal Neto</dt><dd><Amount value={net} /></dd></div>
      <div><dt>IVA (19%)</dt><dd><Amount value={iva} /></dd></div>
      <div className="cot-total"><dt>TOTAL CLP</dt><dd>{formatClp(total)}</dd></div>
    </dl>
  </div>;
}

function OfferTerms({ quotation }: { quotation: Quotation }) {
  const days = quotation.validezDias ?? 5;
  const expiresAt = new Date(new Date(quotation.createdAt).getTime() + days * 86400000);
  return <>
    <section className="cot-terms" aria-label="Datos para transferencia bancaria">
      <h2>CONDICIONES DE LA OFERTA</h2>
      <h2>DATOS DE TRANSFERENCIA</h2>
      <div className="cot-conditions">
        <Field label="Método de pago" value={QUOTATION_PAYMENT_LABELS[quotation.formaPago ?? 'transferencia']} />
        <Field label="Disponibilidad" value={quotation.disponibilidadTrabajo || 'Previa coordinación'} />
        <Field label="Validez" value={days === 1 ? '1 día corrido' : days + ' días corridos'} />
        <Field label="Válida hasta" value={formatDate(expiresAt.toISOString())} />
        <Field label="Asesor asignado" value={quotation.asesor?.nombre ?? '-'} />
      </div>
      {QUOTATION_BANK_ACCOUNTS.map((account) => <div key={account.banco}>
        <Field label="Empresa" value={QUOTATION_BANK_RECIPIENT.empresa.toUpperCase()} />
        <Field label="RUT" value={QUOTATION_BANK_RECIPIENT.rut} />
        <Field label="Banco" value={account.banco.toUpperCase()} strong />
        <Field label="Cta. corriente Nº" value={account.cuenta} strong />
        <Field label="Comprobante a" value={QUOTATION_BANK_RECIPIENT.contacto.toLowerCase()} />
      </div>)}
    </section>
    <p className="cot-disclaimer">* Los productos o servicios con precio menor o igual a uno se encuentran sujetos a confirmación.</p>
  </>;
}

export default function QuotationDocument({ quotation, totalPages }: { quotation: Quotation; totalPages: number }) {
  const pages = getQuotationDocumentPages(quotation);
  return <>{pages.map((page, pageIndex) => <div key={pageIndex} data-quotation-sheet
    className="pdf-paper-sheet cot-paper mx-auto mb-6 flex flex-col justify-between bg-white shadow-2xl"
    style={QUOTATION_SHEET_STYLE}>
    <div>
      <DocumentHeader quotation={quotation} />
      {!page.notesOnly && (page.items.length > 0 || !quotation.items?.length) && <DetailTable page={page} />}
      {page.summary && <PaymentSummary quotation={quotation} />}
      {page.notes && <section className="cot-notes">
        <h2>{page.notesOnly ? 'OBSERVACIONES / CONTINUACIÓN' : 'OBSERVACIONES'}</h2>
        <p>{page.notes}</p>
      </section>}
      {page.summary && <OfferTerms quotation={quotation} />}
      {!page.summary && !page.notesOnly && <p className="cot-continues">Detalle continúa en la página siguiente</p>}
    </div>
    <footer>
      <span>Documento de cotización. No constituye factura ni comprobante de pago.</span>
      <span>Página {pageIndex + 1} de {totalPages}</span>
    </footer>
  </div>)}</>;
}
