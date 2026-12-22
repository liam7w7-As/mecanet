import { formatChilePatente } from '@unithor/shared';
import {
  Download,
  LoaderCircle,
  MessageCircle,
  Printer,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { useCompanyBranding } from './BrandingContext';
import BrandLogo from './BrandLogo';
import FitDocumentPreview from './FitDocumentPreview';
import InspectionPhotoGallery from './InspectionPhotoGallery';
import { useModalOverlay } from '../../hooks/useModalOverlay';
import { useSalesAccessRecord } from '../../hooks/useSalesAccessRecord';
import { groupDocumentItems } from '../../lib/document-divisions';
import { formatClp, formatDateTime } from '../../lib/formatters';
import { renderOfficialPdf } from '../../lib/official-pdf';
import { preparePdfImages } from '../../lib/pdf-images';
import { buildPdfShareText, sharePdfOnWhatsApp } from '../../lib/whatsapp';
import { getWorkOrderPricing } from '../../lib/work-order-pricing';
import QuotationDocument, { getQuotationDocumentPages } from '../quotations/QuotationDocument';
import QuotationPhotoSheets, { getQuotationPhotoPages } from '../quotations/QuotationPhotoSheets';

import type { PdfShareResult } from '../../lib/whatsapp';
import type { Quotation, WorkOrder, WorkOrderInspectionPhoto } from '../../types/entities';

export type PdfDocType = 'work-order' | 'quotation';

export interface PdfPreviewModalProps {
  type: PdfDocType;
  workOrder?: WorkOrder | null;
  quotation?: Quotation | null;
  onClose: () => void;
  onDownload?: () => void;
  shareOnOpen?: boolean;
  onShared?: (result: PdfShareResult) => void;
}

const INVENTORY_ALL_ITEMS: Array<{ key: string; label: string }> = [
  { key: 'botiquin', label: 'Botiquín' },
  { key: 'chaleco_reflectante', label: 'Chaleco reflectante' },
  { key: 'extintor', label: 'Extintor' },
  { key: 'triangulo', label: 'Triángulo' },
  { key: 'control_remoto', label: 'Control remoto' },
  { key: 'manual', label: 'Manual propietario' },
  { key: 'radio', label: 'Radio' },
  { key: 'usb', label: 'USB / Tarjeta' },
  { key: 'rueda_repuesto', label: 'Llanta auxilio' },
  { key: 'llave_ruedas', label: 'Llave de ruedas' },
  { key: 'gata', label: 'Gata' },
  { key: 'herramientas', label: 'Herramientas' },
  { key: 'perno_seguridad', label: 'Perno seguridad' },
  { key: 'enganche', label: 'Enganche / Acople' },
  { key: 'antena', label: 'Antena' },
  { key: 'tapa_combustible', label: 'Tapa combustible' },
  { key: 'tapas_ruedas', label: 'Tapa ruedas' },
  { key: 'limpiaparabrisas', label: 'Plumas limpia.' },
];

const TIRE_LABELS: Record<string, { code: string; text: string }> = {
  bueno: { code: 'A', text: 'Bueno' },
  regular: { code: 'B', text: 'Regular' },
  desgaste_severo: { code: 'C', text: 'Desgaste' },
  baja_presion: { code: 'D', text: 'Baja presión' },
  no_revisado: { code: '-', text: 'N/A' },
};

const FUEL_LABELS: Record<string, string> = {
  vacio: 'Vacío',
  cuarto: '1/4',
  medio: '1/2',
  tres_cuartos: '3/4',
  lleno: 'Lleno',
};

const useFitToPage = (
  measureKey: string,
  onScaleChange?: (scale: number) => void,
) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [measuredScale, setMeasuredScale] = useState(1);

  useLayoutEffect(() => {
    if (!onScaleChange) return;
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    const measure = () => {
      const available = container.clientHeight;
      const natural = content.scrollHeight;
      if (available <= 0 || natural <= 0) {
        setMeasuredScale(1);
        onScaleChange(1);
        return;
      }
      const nextScale = natural > available
        ? Math.min(1, (available - 4) / natural)
        : 1;
      setMeasuredScale(nextScale);
      onScaleChange(nextScale);
    };

    measure();
    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(measure)
      : null;
    observer?.observe(container);
    observer?.observe(content);
    window.addEventListener('resize', measure);
    const fontsReady = document.fonts?.ready;
    if (fontsReady) void fontsReady.then(measure).catch(() => undefined);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measureKey, onScaleChange]);

  return { containerRef, contentRef, scale: measuredScale };
};

// ==========================================
// SUBCOMPONENTES DE HOJAS FÍSICAS (PAPER SHEETS)
// Reutilizados para pantalla, portal de impresión y exportación a PDF
// ==========================================

interface WorkOrderSheetPage1Props {
  workOrder: WorkOrder;
  inventorySet: Set<string>;
  totalPages: number;
  photos: WorkOrderInspectionPhoto[];
  scale?: number;
  onScaleChange?: (scale: number) => void;
}

const WorkOrderDocumentHeader = ({ children }: { children: React.ReactNode }) => {
  const company = useCompanyBranding();

  return (
    <header className="border-b-2 border-[#0E2B4E] pb-2">
      <div className="flex items-start justify-between gap-4">
        <BrandLogo heightClassName="h-8" alt={company.nombreComercial} />
        {children}
      </div>
      <div className="flex flex-wrap gap-x-3 text-[10px] leading-4 text-slate-500">
        {company.rutLine && <span>{company.rutLine}</span>}
        {company.contactLine && <span className="min-w-0 [overflow-wrap:anywhere]">{company.contactLine}</span>}
      </div>
    </header>
  );
};

const WorkOrderSheetPage1: React.FC<WorkOrderSheetPage1Props> = ({
  workOrder,
  inventorySet,
  totalPages,
  photos,
  scale: externalScale = 1,
  onScaleChange,
}) => {
  const items = workOrder.items ?? [];
  const pricing = getWorkOrderPricing(workOrder);
  const divisions = groupDocumentItems(items, (_item, index) => pricing.lines[index]!.subtotal);
  const company = useCompanyBranding();
  const density = items.length > 20 ? 2 : items.length > 10 ? 1 : 0;
  const fit = useFitToPage(
    `${workOrder.id}-${items.length}-${photos.length}`,
    onScaleChange,
  );
  const contentScale = onScaleChange ? fit.scale : externalScale;

  const cellPadding = density === 2 ? 'px-1 py-[2px]' : density === 1 ? 'px-1 py-0.5' : 'px-1.5 py-1';
  const tableText = density === 2 ? 'text-[8px]' : density === 1 ? 'text-[9px]' : 'text-[10px]';
  const totalsText = density === 2 ? 'text-[8.5px]' : density === 1 ? 'text-[9.5px]' : 'text-[10px]';
  const totalText = density === 2 ? 'text-[10px]' : 'text-[11px]';
  const inspectionText = density === 2 ? 'text-[8px]' : density === 1 ? 'text-[9px]' : 'text-[9.5px]';
  const photoHeight = density === 2 ? 44 : density === 1 ? 56 : 74;
  const descriptionClamp = density === 2 ? 2 : 3;

  return (
    <div
      id="pdf-sheet-page-1"
      className="pdf-paper-sheet mx-auto mb-6 flex flex-col bg-white text-slate-800 shadow-2xl"
      style={{
        width: '816px',
        height: '1056px',
        padding: '26px 34px',
        boxSizing: 'border-box',
        fontFamily: "'Segoe UI', Arial, sans-serif",
      }}
    >
      <div>
        <WorkOrderDocumentHeader>
          <div className="text-center">
            <h1 className="text-xl font-black tracking-tight text-[#0E2B4E]">
              ORDEN DE TRABAJO
            </h1>
          </div>
          <div className="text-right text-xs">
            <div>
              Nro: <strong className="text-sm font-black text-[#0E2B4E]">{workOrder.codigo}</strong>
            </div>
            <div>
              Tipo: <strong className="text-[#0E2B4E]">{workOrder.vehicle?.marca ? 'Automotriz' : 'General'}</strong>
            </div>
          </div>
        </WorkOrderDocumentHeader>

        {/* 4 Cards Grid Info OT */}
        <div className="mt-2.5 grid grid-cols-4 gap-2 text-[10.5px] leading-tight">
          {/* Cliente */}
          <div className="min-w-0 break-words rounded border border-slate-200 bg-white p-2">
            <div className="mb-1 text-[9px] font-black uppercase text-[#0E2B4E]">
              INFORMACIÓN CLIENTE
            </div>
            <div><strong>Cliente:</strong> {workOrder.client?.nombre ?? 'Sin cliente'}</div>
            <div><strong>RUT:</strong> {workOrder.client?.rut ?? 'Sin RUT'}</div>
            <div><strong>Contacto:</strong> {workOrder.contact?.nombre ?? workOrder.client?.nombre ?? '-'}</div>
            <div><strong>Celular:</strong> {workOrder.client?.telefono ?? '-'}</div>
          </div>

          {/* Facturación */}
          <div className="min-w-0 break-words rounded border border-slate-200 bg-white p-2">
            <div className="mb-1 text-[9px] font-black uppercase text-[#0E2B4E]">
              DATOS DE FACTURACIÓN
            </div>
            <div><strong>R.U.T. Fact:</strong> {workOrder.billing?.rut ?? workOrder.client?.rut ?? '-'}</div>
            <div><strong>Nombre Fact:</strong> {workOrder.billing?.nombre ?? workOrder.client?.nombre ?? '-'}</div>
            <div><strong>Correo:</strong> {workOrder.billing?.email ?? workOrder.client?.email ?? '-'}</div>
            <div><strong>Dirección:</strong> {workOrder.billing?.direccion ?? '-'}</div>
          </div>

          {/* Vehículo */}
          <div className="min-w-0 break-words rounded border border-slate-200 bg-white p-2">
            <div className="mb-1 text-[9px] font-black uppercase text-[#0E2B4E]">
              INFORMACIÓN VEHÍCULO
            </div>
            <div>
              <strong>Patente:</strong> <strong className="text-[#0E2B4E]">{formatChilePatente(workOrder.vehicle?.patente) || '-'}</strong>
            </div>
            <div><strong>Marca/Mod:</strong> {[workOrder.vehicle?.marca, workOrder.vehicle?.modelo].filter(Boolean).join(' ') || '-'}</div>
            <div><strong>Año:</strong> {workOrder.vehicle?.ano ?? '-'} | <strong>Color:</strong> {workOrder.vehicle?.color ?? '-'}</div>
            <div><strong>Combustible:</strong> {workOrder.vehicle?.combustible ?? '-'}</div>
          </div>

          {/* Recepción */}
          <div className="min-w-0 break-words rounded border border-slate-200 bg-white p-2">
            <div className="mb-1 text-[9px] font-black uppercase text-[#0E2B4E]">
              DATOS DE RECEPCIÓN
            </div>
            <div>
              <strong>Km:</strong> {workOrder.kilometrajeIngreso !== null ? `${workOrder.kilometrajeIngreso.toLocaleString('es-CL')} km` : '-'}
            </div>
            <div>
              <strong>Tanque:</strong> {workOrder.inspection?.nivelCombustible ? (FUEL_LABELS[workOrder.inspection.nivelCombustible] ?? workOrder.inspection.nivelCombustible) : '-'}
            </div>
            <div><strong>Asesor:</strong> {workOrder.creator?.nombre ?? 'Recepción'}</div>
            <div><strong>Fecha:</strong> {formatDateTime(workOrder.fechaIngreso)}</div>
          </div>
        </div>

      </div>

      {/* Cuerpo adaptativo: trabajos, inspección y fotos caben siempre en el anverso */}
      <div ref={fit.containerRef} className="mt-3 min-h-0 flex-1 overflow-hidden">
        <div
          ref={fit.contentRef}
          style={{
            transform: contentScale !== 1 ? `scale(${contentScale})` : undefined,
            transformOrigin: 'top center',
          }}
        >
          {/* Tabla: TRABAJOS A REALIZAR */}
          <div className="mb-1 text-[10px] font-black uppercase tracking-wider text-[#0E2B4E]">
            TRABAJOS A REALIZAR / REPUESTOS
          </div>
          <table className={`w-full border-collapse ${tableText}`}>
            <thead>
              <tr className="bg-[#0E2B4E] text-white">
                <th className={`${cellPadding} text-center font-bold`}>#</th>
                <th className={`${cellPadding} text-left font-bold`}>DESCRIPCIÓN</th>
                <th className={`${cellPadding} text-center font-bold`}>CANT.</th>
                <th className={`${cellPadding} text-right font-bold`}>PRECIO</th>
                <th className={`${cellPadding} text-right font-bold`}>SUBT. NETO</th>
              </tr>
            </thead>
            <tbody>
              {items.length > 0 ? (
                divisions.map((group, groupIndex) => <React.Fragment key={group.division}>
                  <tr data-document-division={group.division} className="bg-slate-100 text-[#0E2B4E]">
                    <th colSpan={5} className={`${cellPadding} text-left font-bold`}>{group.label}</th>
                  </tr>
                  {group.lines.map(({ item, originalIndex }, index) => (
                    <tr key={item.id ?? originalIndex} data-document-item className="border-b border-slate-200">
                      <td className={`${cellPadding} text-center text-slate-500`}>{divisions.slice(0, groupIndex).reduce((count, area) => count + area.lines.length, 0) + index + 1}</td>
                      <td className={`${cellPadding} font-bold text-[#0E2B4E]`}>
                        <span
                          style={{
                            display: '-webkit-box',
                            WebkitLineClamp: descriptionClamp,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {item.descripcion}
                        </span>
                      </td>
                      <td className={`${cellPadding} text-center`}>{item.cantidad}</td>
                      <td className={`${cellPadding} text-right`}>{formatClp(item.precioUnitario)}</td>
                      <td className={`${cellPadding} text-right font-bold text-[#0E2B4E]`}>{formatClp(pricing.lines[originalIndex]!.subtotal)}</td>
                    </tr>
                  ))}
                  <tr data-document-subtotal={group.division} className="border-b border-slate-300 bg-slate-50 font-bold text-[#0E2B4E]">
                    <td colSpan={4} className={`${cellPadding} text-right`}>Subtotal {group.division === 'DP' ? 'D&P' : group.division} (neto)</td>
                    <td className={`${cellPadding} text-right`}>{formatClp(group.subtotal)}</td>
                  </tr>
                </React.Fragment>)
              ) : (
                <tr className="border-b border-slate-200">
                  <td colSpan={5} className="p-2 text-center text-slate-400">
                    Evaluación inicial de taller / Diagnóstico general
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {pricing.descuentoGeneral > 0 && <p className="mt-1 text-[8px] text-slate-500">Subtotales por área con descuentos por ítem, antes del descuento general e IVA.</p>}

          {/* Resumen Totales */}
          <div className="mt-1 flex justify-end">
            <div className={`w-48 ${totalsText}`}>
              <div className="flex justify-between py-0.5">
                <span className="text-slate-600">{pricing.descuentoTotal > 0 ? 'Subtotal bruto:' : 'Neto:'}</span>
                <span className="font-bold">{formatClp(pricing.subtotal)}</span>
              </div>
              {pricing.descuentoLineas > 0 && <div className="flex justify-between py-0.5">
                <span className="text-slate-600">Dto. por ítem:</span>
                <span className="font-bold">−{formatClp(pricing.descuentoLineas)}</span>
              </div>}
              {pricing.descuentoGeneral > 0 && <div className="flex justify-between py-0.5">
                <span className="text-slate-600">Dto. general{workOrder.descuentoTipo === 'porcentaje' ? ` (${workOrder.descuentoValor}%)` : ''}:</span>
                <span className="font-bold">−{formatClp(pricing.descuentoGeneral)}</span>
              </div>}
              {pricing.descuentoTotal > 0 && <div className="flex justify-between py-0.5">
                <span className="text-slate-600">Neto:</span>
                <span className="font-bold">{formatClp(pricing.neto)}</span>
              </div>}
              <div className="flex justify-between py-0.5">
                <span className="text-slate-600">IVA (19%):</span>
                <span className="font-bold">{formatClp(pricing.iva)}</span>
              </div>
              <div className={`flex justify-between border-t border-slate-300 py-0.5 ${totalText} font-black text-[#0E2B4E]`}>
                <span>TOTAL:</span>
                <span>{formatClp(pricing.total)}</span>
              </div>
            </div>
          </div>

          {/* BLOQUE INSPECCIÓN DE RECEPCIÓN */}
          <div className={`mt-2.5 rounded border border-slate-300 bg-slate-50/50 p-2 ${inspectionText}`}>
            <div className="mb-1.5 flex items-center justify-between border-b border-slate-200 pb-1">
              <span className="font-black uppercase tracking-wider text-[#0E2B4E]">
                INSPECCIÓN DE INGRESO
              </span>
              <div className="flex items-center gap-3 font-semibold text-slate-700">
                <span>
                  Llantas: DI: <strong>{TIRE_LABELS[workOrder.inspection?.llantaDelanteraIzquierda ?? '']?.text ?? '-'}</strong> |
                  DD: <strong>{TIRE_LABELS[workOrder.inspection?.llantaDelanteraDerecha ?? '']?.text ?? '-'}</strong> |
                  TI: <strong>{TIRE_LABELS[workOrder.inspection?.llantaTraseraIzquierda ?? '']?.text ?? '-'}</strong> |
                  TD: <strong>{TIRE_LABELS[workOrder.inspection?.llantaTraseraDerecha ?? '']?.text ?? '-'}</strong>
                </span>
              </div>
            </div>

            {/* Inventario 18 items */}
            <div className={`grid grid-cols-6 gap-x-2 ${density === 0 ? 'gap-y-1' : 'gap-y-0.5'}`}>
              {INVENTORY_ALL_ITEMS.map((inv) => {
                const checked = inventorySet.has(inv.key);
                return (
                  <div key={inv.key} className="flex items-center gap-1">
                    <span
                      className={`flex h-3 w-3 items-center justify-center rounded-sm border text-[8px] font-black ${checked
                          ? 'border-[#0E2B4E] bg-[#0E2B4E] text-white'
                          : 'border-slate-300 bg-white text-transparent'
                        }`}
                    >
                      ✓
                    </span>
                    <span className={`truncate ${checked ? 'font-bold text-slate-900' : 'text-slate-400'}`}>
                      {inv.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Observaciones y Objetos de Valor */}
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-slate-200 pt-1.5">
              <div>
                <strong className="text-[#0E2B4E]">Objetos de valor:</strong>{' '}
                <span className="text-slate-700">{workOrder.inspection?.objetosValor || 'Ninguno'}</span>
              </div>
              <div>
                <strong className="text-[#0E2B4E]">Observaciones:</strong>{' '}
                <span className="text-slate-700">{workOrder.inspection?.observaciones || workOrder.descripcion || 'Sin observaciones'}</span>
              </div>
            </div>
          </div>

          {/* Registro fotográfico de recepción dentro del anverso */}
          {photos.length > 0 && (
            <InspectionPhotoGallery photos={photos} width={748} maxPhotoHeight={photoHeight} />
          )}
        </div>
      </div>

      {/* Footer Anverso */}
      <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-1 text-[9px] text-slate-500">
        <div>{company.addressLine}</div>
        <div>Página 1 de {totalPages}</div>
      </div>
    </div>
  );
};

interface WorkOrderSheetPage2Props {
  workOrder: WorkOrder;
  totalPages: number;
}

const WorkOrderSheetPage2: React.FC<WorkOrderSheetPage2Props> = ({ workOrder, totalPages }) => {
  const company = useCompanyBranding();

  return (
    <div
      id="pdf-sheet-page-2"
      className="pdf-paper-sheet mx-auto flex flex-col justify-between bg-white text-slate-800 shadow-2xl"
      style={{
        width: '816px',
        minHeight: '1056px',
        padding: '26px 34px',
        boxSizing: 'border-box',
        fontFamily: "'Segoe UI', Arial, sans-serif",
      }}
    >
      <div>
        <WorkOrderDocumentHeader>
          <div className="text-right">
            <h2 className="text-sm font-black text-[#0E2B4E]">
              ORDEN DE TRABAJO N°: {workOrder.codigo}
            </h2>
            <div className="text-xs font-bold text-slate-600">
              CONDICIONES GENERALES DEL SERVICIO
            </div>
          </div>
        </WorkOrderDocumentHeader>

        {/* 12 Cláusulas Legales Oficiales */}
        <div className="mt-3 text-justify text-[9px] leading-relaxed text-slate-700">
          <p className="mb-1.5">
            <strong>1.</strong> El presente contrato de Prestación de Servicios es convenido entre {company.razonSocial}, y la persona nombrada en el anverso de este documento "Orden de trabajo" denominado CLIENTE.
          </p>
          <p className="mb-1.5">
            <strong>2.</strong> El CLIENTE declara que es propietario del automóvil especificado en la Orden de Trabajo, o tener autorización escrita del propietario para encargar trabajos y entregar el vehículo a {company.razonSocial}.
          </p>
          <p className="mb-1.5">
            <strong>3.</strong> El CLIENTE contrata los servicios de {company.razonSocial}., para que realice trabajos especificados en la Orden de Trabajo bajo el rubro "Trabajos a realizar", el trabajo incluye: repuestos, material y servicios terceros necesarios. También autoriza a {company.razonSocial} a realizar los traslados del vehículo individualizado en el formulario Orden de Trabajo por los recorridos calles, carreteras, autopistas y otros lugares dentro del radio urbano a fin de efectuar pruebas e inspecciones necesarias.
          </p>
          <p className="mb-1.5">
            <strong>4.</strong> El CLIENTE a tiempo de hacer la entrega del vehículo en el taller, se obliga a retirar todo objeto de valor en el interior de la movilidad, quedando establecido que todos los accesorios serán dejados bajo inventario; asimismo el CLIENTE, se obliga a informar al taller sobre trabajos anteriores en otros talleres y proporcionar información que ayude en la ejecución óptima del trabajo. Así mismo {company.razonSocial} no será responsable por los defectos no visibles, que puedan tener el vehículo al momento de la recepción.
          </p>
          <p className="mb-1.5">
            <strong>5.</strong> Los precios cotizados en la Orden de Trabajo incluyen impuestos fiscales y se refieren al servicio específico cotizado. Reparaciones y/o materiales cotizados en la orden de trabajo con valor referencial están en evaluación para definir su valor que será informado al cliente previo a su compra o realización. No incluyen reparaciones ni materiales que no estuvieran considerados ni especificados en la Orden de Trabajo o sea que no son parte de este mismo servicio. En caso de requerir trabajos o repuestos adicionales estos serán cobrados de acuerdo con la tasa de mano de obra vigente y los repuestos por los precios de venta normales y vigentes a la fecha.
          </p>
          <p className="mb-1.5">
            <strong>6.</strong> En el caso que se requiera la importación de repuestos, para la ejecución de los servicios encargados, el CLIENTE pagará el 50% (cincuenta por ciento) del valor de los repuestos en el momento de la confirmación del pedido.
          </p>
          <p className="mb-1.5">
            <strong>7.</strong> Una vez que se ha informado al CLIENTE que los trabajos están concluidos, el CLIENTE deberá recoger el vehículo dentro de diez días hábiles siguientes a su notificación. A partir del onceavo día, {company.razonSocial} se reserva el derecho de cobrar estacionamiento por valor de diez mil pesos más IVA por día calendario e incluir el valor en la facturación del servicio prestado.
          </p>
          <p className="mb-1.5">
            <strong>8.</strong> Para proceder al retiro del vehículo, el CLIENTE debe proceder al pago total del valor del trabajo encomendado de acuerdo a la factura que le extienda {company.razonSocial}, por los trabajos, servicios y materiales de la Orden de Trabajo presente, otras cotizaciones y/o adiciones que se sumen al requerimiento del cliente y por adiciones que autorice el CLIENTE incluso verbalmente. En el caso que el CLIENTE no cancele su deuda en su totalidad y no cuente con una línea de crédito vigente, el automóvil no será devuelto y quedará como garantía de pago en {company.razonSocial} hasta que sea cancelada toda la deuda.
          </p>
          <p className="mb-1.5">
            <strong>9.</strong> La entrega del vehículo se realizará exclusivamente a la persona que figura como CLIENTE en la Orden de trabajo presentando su ejemplar de la Orden de trabajo emitido por {company.razonSocial}. En caso contrario la persona que recoge la movilidad tiene el deber de identificarse como propietario legítimo o presentar el poder correspondiente.
          </p>
          <p className="mb-1.5">
            <strong>10.</strong> Los repuestos cuyo reemplazo fue pagado por el CLIENTE están a su disposición en el momento de la entrega del vehículo. Los repuestos no reclamados en ese momento son destruidos y por lo tanto, no se puede tomar consideración posterior al respecto, no se podrá imputar al costo de la reparación parte alguna de los repuestos reemplazados.
          </p>
          <p className="mb-1.5">
            <strong>11.</strong> El CLIENTE a tiempo de recibir el vehículo, deberá firmar la Orden de trabajo, dando su conformidad por la recepción del vehículo y la inexistencia de daños y/o objetos perdidos. Cualquier reclamo el CLIENTE tiene que hacer presente en el momento de la entrega, reclamos posteriores acerca de daños y/o objetos perdidos serán rechazados.
          </p>
          <p className="mb-1.5">
            <strong>12.</strong> El CLIENTE autoriza a {company.razonSocial} guardar los datos que contiene la Orden de trabajo y los datos de la factura correspondiente en su base de datos.
          </p>
        </div>

        {/* Doble Recuadro de Firmas */}
        <div className="mt-8 grid grid-cols-2 gap-8 text-[10px]">
          <div className="rounded border border-slate-300 p-4 text-center">
            <div className="h-14"></div>
            <div className="border-t border-slate-400 pt-1.5 font-black text-[#0E2B4E]">
              FIRMA ASESOR {company.nombreComercial}
            </div>
            <div className="text-[9px] text-slate-500">{company.razonSocial}</div>
          </div>

          <div className="rounded border border-slate-300 p-4 text-center">
            <div className="h-14"></div>
            <div className="border-t border-slate-400 pt-1.5 font-black text-[#0E2B4E]">
              FIRMA CLIENTE / CONFORMIDAD
            </div>
            <div className="text-[9px] text-slate-500">
              RUT: ____________________ Fecha: ___/___/______
            </div>
          </div>
        </div>
      </div>

      {/* Footer Reverso */}
      <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-1 text-[9px] text-slate-500">
        <div>{company.addressLine}</div>
        <div>Página 2 de {totalPages}</div>
      </div>
    </div>
  );
};


interface InspectionPhotosSheetProps {
  photos: WorkOrderInspectionPhoto[];
  code: string;
  workOrderCode: string;
  clientName: string;
  vehicle: string;
  totalPages: number;
  pageNumber?: number;
}

const InspectionPhotosSheet = ({ photos, code, workOrderCode, clientName, vehicle, totalPages, pageNumber = totalPages }: InspectionPhotosSheetProps) => {
  const company = useCompanyBranding();

  return (
    <div className="pdf-paper-sheet mx-auto flex flex-col justify-between bg-white text-slate-800 shadow-2xl"
      style={{ width: 816, minHeight: 1056, padding: '26px 34px', boxSizing: 'border-box', fontFamily: "'Segoe UI', Arial, sans-serif" }}>
      <div>
        <div className="flex items-start justify-between border-b-2 border-[#0E2B4E] pb-2">
          <BrandLogo heightClassName="h-8" alt={company.nombreComercial} />
          <div className="text-right text-[#0E2B4E]">
            <h2 className="text-sm font-black">REGISTRO FOTOGRÁFICO</h2>
            <div className="text-xs font-bold">{code}</div>
          </div>
        </div>
        <div className="my-4 grid grid-cols-2 gap-2 text-[10px]">
          <div><strong>Cliente:</strong> {clientName}</div>
          <div><strong>Vehículo:</strong> {vehicle}</div>
          <div className="col-span-2 text-slate-500">Inspección de recepción: {workOrderCode}</div>
        </div>
        <InspectionPhotoGallery photos={photos} width={748} maxPhotoHeight={212} />
      </div>
      <div className="mt-3 flex justify-between border-t border-slate-200 pt-1 text-[9px] text-slate-500">
        <div>{company.nombreComercial} | Anexo fotográfico de recepción | {code}</div>
        <div>Fotos de recepción ({photos.length}) · Página {pageNumber} de {totalPages}</div>
      </div>
    </div>
  );
};

const getQuotationTotalPages = (quotation: Quotation): number =>
  getQuotationDocumentPages(quotation).length + (quotation.workOrder?.inspectionPhotos?.length ? 1 : 0)
  + getQuotationPhotoPages(quotation).length;

const QuotationInspectionPhotosSheet = ({ quotation, totalPages }: { quotation: Quotation; totalPages: number }) => {
  const photos = quotation.workOrder?.inspectionPhotos ?? [];
  if (!photos.length) return null;
  return <InspectionPhotosSheet photos={photos} code={quotation.codigo}
    workOrderCode={quotation.workOrder?.codigo ?? quotation.codigo}
    clientName={quotation.client?.nombre ?? 'Sin cliente'}
    vehicle={[formatChilePatente(quotation.vehicle?.patente), quotation.vehicle?.marca, quotation.vehicle?.modelo]
      .filter(Boolean).join(' ') || 'Sin vehículo'}
    totalPages={totalPages} pageNumber={getQuotationDocumentPages(quotation).length + 1} />;
};

const QuotationAttachedPhotosSheets = ({ quotation, totalPages }: { quotation: Quotation; totalPages: number }) =>
  <QuotationPhotoSheets quotation={quotation} totalPages={totalPages}
    firstPage={getQuotationDocumentPages(quotation).length + (quotation.workOrder?.inspectionPhotos?.length ? 1 : 0) + 1} />;

// ==========================================
// COMPONENTE PRINCIPAL
// ==========================================


export const OfficialDocumentSheets = ({
  type, workOrder, quotation, measure = true, scale = 1,
}: Pick<PdfPreviewModalProps, 'type' | 'workOrder' | 'quotation'> & { measure?: boolean; scale?: number }) => {
  const [measuredScale, setMeasuredScale] = useState(1);
  if (type === 'work-order' && workOrder) {
    return <div data-official-template="work-order">
      <WorkOrderSheetPage1 workOrder={workOrder} inventorySet={new Set(workOrder.inspection?.inventario ?? [])}
        totalPages={2}
        photos={workOrder.inspection?.photos ?? []} scale={measure ? measuredScale : scale}
        onScaleChange={measure ? setMeasuredScale : undefined} />
      <WorkOrderSheetPage2 workOrder={workOrder} totalPages={2} />
    </div>;
  }
  if (!quotation) return null;
  const totalPages = getQuotationTotalPages(quotation);
  return <div data-official-template="quotation">
    <QuotationDocument quotation={quotation} totalPages={totalPages} />
    <QuotationInspectionPhotosSheet quotation={quotation} totalPages={totalPages} />
    <QuotationAttachedPhotosSheets quotation={quotation} totalPages={totalPages} />
  </div>;
};

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({
  type,
  workOrder,
  quotation,
  onClose,
  onDownload,
  shareOnOpen = false,
  onShared,
}) => {
  const [activeTab, setActiveTab] = useState<'pag1' | 'pag2' | 'photos'>('pag1');
  const [isGrayscale, setIsGrayscale] = useState<boolean>(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [isSharing, setIsSharing] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [page1Scale, setPage1Scale] = useState(1);
  const shareTriggeredRef = useRef(false);
  const shareInFlightRef = useRef(false);
  const setPreviewPanel = useModalOverlay({ isOpen: true, onClose, isPending: isGeneratingPdf || isSharing });
  const company = useCompanyBranding();

  const isOT = type === 'work-order';
  useSalesAccessRecord(isOT ? 'work_order' : 'quotation', (isOT ? workOrder?.id : quotation?.id) ?? 0, onClose);
  const displayCode = isOT
    ? workOrder?.codigo ?? 'OT-S/N'
    : quotation?.codigo ?? 'COT-S/N';
  const photos = isOT ? workOrder?.inspection?.photos ?? [] : quotation?.workOrder?.inspectionPhotos ?? [];
  const attachedPhotos = !isOT && quotation ? getQuotationPhotoPages(quotation).flat() : [];
  const photoCount = photos.length + attachedPhotos.length;
  const hasPhotos = photoCount > 0;
  const totalPages = isOT
    ? 2
    : (quotation ? getQuotationTotalPages(quotation) : 1);
  const photosSheet = !isOT && quotation && hasPhotos
    ? <><QuotationInspectionPhotosSheet quotation={quotation} totalPages={totalPages} />
      <QuotationAttachedPhotosSheets quotation={quotation} totalPages={totalPages} /></> : null;

  const inventorySet = new Set(workOrder?.inspection?.inventario ?? []);

  // Medidas del papel: Letter a 96DPI (8.5in x 11in). Debe coincidir con
  // el estilo inline de .pdf-paper-sheet (width 816px, minHeight 1056px).

  // Impresión nativa del navegador.
  // Usa el mismo portal (#unithor-print-portal) que la vista previa,
  // por lo que el papel impreso es idéntico al que se ve en pantalla.
  const handlePrint = async () => {
    const portal = document.getElementById('unithor-print-portal');
    setPdfError(null);
    setIsGeneratingPdf(true);
    try {
      if (portal) await preparePdfImages(portal);
      window.print();
    } catch {
      setPdfError('No se pudieron cargar todas las fotos. Reintenta la impresión.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Descarga directa como archivo PDF con el mismo diseño de la vista previa.
  // Usa html-to-image (SVG foreignObject, soporta Tailwind grid/flex) + jsPDF.
  // html2canvas/html2pdf generaba hojas en blanco, por eso se cambió de librería.
  const createPdfFile = async (): Promise<{ blob: Blob; filename: string } | null> => {
    const portal = document.getElementById('unithor-print-portal');
    if (!portal) {
      window.print();
      return null;
    }

    setIsGeneratingPdf(true);
    setPdfError(null);
    try {
      return { blob: await renderOfficialPdf(portal, { grayscale: isGrayscale }), filename: displayCode + '.pdf' };
    } catch {
      setPdfError('No se pudo preparar el PDF. Comprueba que todas las fotos estén cargadas y reintenta.');
      return null;
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (onDownload) {
      onDownload();
      return;
    }
    const file = await createPdfFile();
    if (!file) return;
    const url = URL.createObjectURL(file.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };

  const handleSharePdf = async () => {
    if (shareInFlightRef.current) return;
    shareInFlightRef.current = true;
    setIsSharing(true);
    try {
      const file = await createPdfFile();
      if (!file) return;
      const result = await sharePdfOnWhatsApp({
        blob: file.blob,
        filename: file.filename,
        title: `${isOT ? 'Orden de trabajo' : 'Cotización'} ${displayCode}`,
        text: buildPdfShareText({
          documentLabel: isOT ? 'la orden de trabajo' : 'la cotización',
          code: displayCode,
          clientName: isOT ? workOrder?.client?.nombre : quotation?.client?.nombre,
          patente: isOT ? formatChilePatente(workOrder?.vehicle?.patente) : formatChilePatente(quotation?.vehicle?.patente),
        }),
        phone: isOT
          ? workOrder?.client?.telefono ?? workOrder?.contact?.telefono
          : quotation?.client?.telefono,
      });
      onShared?.(result);
    } finally {
      shareInFlightRef.current = false;
      setIsSharing(false);
      shareTriggeredRef.current = true;
    }
  };

  useEffect(() => {
    if (!shareOnOpen || shareTriggeredRef.current) return;
    shareTriggeredRef.current = true;
    const timer = window.setTimeout(() => {
      void handleSharePdf();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [shareOnOpen]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-2 sm:p-4 backdrop-blur-sm"
      data-preview-type={type}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-modal-title"
    >
      {/* Estilos CSS nativos de impresión Letter a 96DPI sin bordes ni elementos externos */}
      <style>{`
        @media screen {
          #unithor-print-portal {
            display: none !important;
          }
        }
        @media print {
          @page {
            size: letter portrait;
            margin: 0;
          }
          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            color-adjust: exact !important;
          }
          /* Ocultar todo el árbol de React excepto el portal de impresión */
          body > *:not(#unithor-print-portal) {
            display: none !important;
          }
          #unithor-print-portal {
            display: block !important;
            position: static !important;
            left: 0 !important;
            top: 0 !important;
            width: 816px !important;
            margin: 0 auto !important;
            padding: 0 !important;
            background: #ffffff !important;
            visibility: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #unithor-print-portal .pdf-print-wrapper {
            display: block !important;
            width: 816px !important;
            margin: 0 auto !important;
          }
          #unithor-print-portal .pdf-paper-sheet {
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            box-shadow: none !important;
            border-radius: 0 !important;
            margin: 0 auto !important;
            width: 816px !important;
            max-width: 816px !important;
            min-height: 1056px !important;
            height: 1056px !important;
            padding: 26px 34px !important;
            box-sizing: border-box !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            page-break-after: always !important;
            break-after: page !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #unithor-print-portal .pdf-paper-sheet:last-child {
            page-break-after: auto !important;
            break-after: auto !important;
          }
        }
      `}</style>

      {/* Contenedor Modal en Pantalla */}
      <motion.div
        id="unithor-pdf-preview-root"
        ref={setPreviewPanel}
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.96, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
        className="relative flex h-[95vh] w-full max-w-[940px] flex-col overflow-hidden rounded-2xl bg-slate-900 shadow-2xl border border-slate-700/50"
      >
        {pdfError && <div role="alert" className="bg-red-50 px-4 py-2 text-sm text-red-800">{pdfError}</div>}
        {/* Barra superior de herramientas */}
        <header className="flex flex-col gap-2 border-b border-slate-800 bg-[#131b2e] px-4 py-3 text-white sm:px-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {isOT && <BrandLogo heightClassName="h-6" alt={company.nombreComercial} className="rounded bg-white px-1.5 py-1" />}
              <h2
                id="pdf-modal-title"
                className="text-base font-extrabold tracking-tight text-white sm:text-lg"
              >
                {isOT ? (
                  <>Vista Previa PDF: <span className="text-blue-400 font-mono">{displayCode}</span></>
                ) : (
                  <>Vista previa / Descargar PDF<span className="sr-only"> · {displayCode}</span></>
                )}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition hover:bg-red-600 focus:outline-none"
              aria-label="Cerrar vista previa"
              title="Cerrar"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Fila de controles: Pestañas, Color y Acciones */}
          <div className="pdf-preview-tools flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              {/* Paginador para OT */}
              {isOT && (
                <div className="flex rounded-lg border border-slate-700 bg-slate-800/90 p-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('pag1')}
                    className={`rounded-md px-3 py-1 text-xs font-bold transition ${activeTab === 'pag1'
                        ? 'bg-brand-blue text-white shadow'
                        : 'text-slate-400 hover:text-white'
                      }`}
                  >
                    Pág 1 (Anverso)
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('pag2')}
                    className={`rounded-md px-3 py-1 text-xs font-bold transition ${activeTab === 'pag2'
                        ? 'bg-brand-blue text-white shadow'
                        : 'text-slate-400 hover:text-white'
                      }`}
                  >
                    Pág 2 (Reverso Legal)
                  </button>
                </div>
              )}

              {!isOT && hasPhotos && <button type="button" aria-pressed={activeTab === 'pag1'} onClick={() => setActiveTab('pag1')}
                className={`rounded-md px-3 py-1 text-xs font-bold ${activeTab === 'pag1' ? 'bg-brand-blue text-white' : 'text-slate-400'}`}>Cotización</button>}
              {!isOT && hasPhotos && <button type="button" aria-pressed={activeTab === 'photos'} onClick={() => setActiveTab('photos')}
                className={`rounded-md px-3 py-1 text-xs font-bold ${activeTab === 'photos' ? 'bg-brand-blue text-white' : 'text-slate-400'}`}>{attachedPhotos.length ? 'Fotos adjuntas' : 'Fotos de recepción'} ({photoCount})</button>}

              {/* Selector Color / B&N */}
              <div className="flex rounded-lg border border-slate-700 bg-slate-800/90 p-1">
                <button
                  type="button"
                  onClick={() => setIsGrayscale(false)}
                  aria-pressed={!isGrayscale}
                  className={`rounded-md px-3 py-1 text-xs font-bold transition ${!isGrayscale
                      ? 'bg-slate-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                    }`}
                >
                  Color
                </button>
                <button
                  type="button"
                  onClick={() => setIsGrayscale(true)}
                  aria-pressed={isGrayscale}
                  className={`rounded-md px-3 py-1 text-xs font-bold transition ${isGrayscale
                      ? 'bg-slate-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                    }`}
                >
                  B/N
                </button>
              </div>
            </div>

            {/* Botones de acción: Imprimir y Descargar PDF */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrint}
                disabled={isGeneratingPdf}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-bold text-white transition hover:bg-white/20"
                title="Imprimir documento físico o mediante diálogo de impresión del sistema"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Imprimir</span>
              </button>

              <button
                type="button"
                onClick={handleSharePdf}
                disabled={isGeneratingPdf || isSharing}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#25D366] px-3 text-xs font-bold text-[#073B1E] transition hover:bg-[#1fbe5a] disabled:opacity-75"
                title="Compartir el PDF por WhatsApp"
              >
                {isSharing ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <MessageCircle className="h-3.5 w-3.5" />
                )}
                <span>WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadPdf}
                data-preview-download
                disabled={isGeneratingPdf || isSharing}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#00A8E8] px-3 text-xs font-bold text-white transition hover:bg-sky-500 disabled:opacity-75"
                title="Descargar archivo PDF directamente a tu equipo"
              >
                {isGeneratingPdf ? (
                  <>
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                    <span>Generando PDF...</span>
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    <span>Descargar PDF</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Lienzo con fondo oscuro de mesa de trabajo (Previsualización en Pantalla) */}
        <div
          className="pdf-preview-scroll min-h-0 min-w-0 flex-1 overflow-auto bg-slate-800/80 p-3 sm:p-6"
          style={{
            filter: isGrayscale ? 'grayscale(100%)' : 'none',
          }}
        >
          <FitDocumentPreview>
            {activeTab === 'photos' && photosSheet}
            {activeTab !== 'photos' && isOT && workOrder && (
              <div className="pdf-print-wrapper mx-auto">
                {activeTab === 'pag1' ? (
                  <WorkOrderSheetPage1
                    workOrder={workOrder}
                    inventorySet={inventorySet}
                    totalPages={totalPages}
                    photos={photos}
                    onScaleChange={setPage1Scale}
                  />
                ) : (
                  <WorkOrderSheetPage2 workOrder={workOrder} totalPages={totalPages} />
                )}
              </div>
            )}

            {activeTab !== 'photos' && !isOT && quotation && (
              <div className="pdf-print-wrapper mx-auto">
                <QuotationDocument quotation={quotation} totalPages={totalPages} />
              </div>
            )}
          </FitDocumentPreview>
        </div>
      </motion.div>

      {/* PORTAL DE IMPRESIÓN Y EXPORTACIÓN
          Se renderiza directamente en document.body para evitar que las reglas @media print
          oculten los elementos al apagar #root. Siempre incluye todas las páginas. */}
      {createPortal(
        <div id="unithor-print-portal" aria-hidden="true">
          <div className="pdf-print-wrapper" style={{ filter: isGrayscale ? 'grayscale(100%)' : 'none' }}><OfficialDocumentSheets type={type} workOrder={workOrder} quotation={quotation} measure={false} scale={page1Scale} /></div>
        </div>,
        document.body,
      )}
    </div>
  );
};

export default PdfPreviewModal;
