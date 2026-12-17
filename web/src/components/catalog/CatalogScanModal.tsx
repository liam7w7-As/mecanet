import {
  CATALOG_ACC_SUBCATEGORIES,
  CATALOG_ACC_SUBCATEGORY_LABELS,
  UNIT_MEASURES,
  UNIT_MEASURE_LABELS,
  createCatalogItemsBulkSchema,
  type CatalogAccSubcategory,
  type CatalogScanResult,
  type UnitMeasure,
} from '@unithor/shared';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileImage,
  LoaderCircle,
  Plus,
  Sparkles,
  Trash2,
  Warehouse,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  useCreateCatalogItemsBulkMutation,
  useScanCatalogImageMutation,
} from '../../hooks/useCatalog';
import { useModalOverlay } from '../../hooks/useModalOverlay';
import { useWarehouses } from '../../hooks/useWarehouses';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import ModalHeader from '../common/ModalHeader';

interface CatalogScanModalProps {
  onClose: () => void;
}

interface DraftItem {
  id: string;
  nombre: string;
  codigo: string;
  descripcion: string;
  precio: string;
  cantidad: string;
  aPedido: boolean;
  subcategoria: CatalogAccSubcategory | '';
  unidadMedida: UnitMeasure;
}

const inputClassName =
  'h-10 w-full rounded-lg border border-brand-line bg-white px-3 text-sm outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/15 aria-[invalid=true]:border-brand-coralInk';

const toDraft = (item: CatalogScanResult['items'][number], index: number): DraftItem => ({
  id: `scan-${Date.now()}-${index}`,
  nombre: item.nombre,
  codigo: item.codigo ?? '',
  descripcion: item.descripcion ?? '',
  precio: item.precio === null ? '' : String(item.precio),
  cantidad: item.aPedido ? '' : item.cantidad === null ? '' : String(item.cantidad),
  aPedido: item.aPedido,
  subcategoria: item.subcategoria ?? '',
  unidadMedida: item.unidadMedida,
});

const blankDraft = (): DraftItem => ({
  id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  nombre: '',
  codigo: '',
  descripcion: '',
  precio: '',
  cantidad: '',
  aPedido: false,
  subcategoria: '',
  unidadMedida: 'unidad',
});

const draftError = (item: DraftItem): string | null => {
  if (item.nombre.trim().length < 2) return 'El nombre debe tener al menos 2 caracteres.';
  if (item.precio !== '' && (!Number.isFinite(Number(item.precio)) || Number(item.precio) < 0))
    return 'El precio debe ser un número mayor o igual a cero.';
  if (item.cantidad !== '' && !/^\d+$/.test(item.cantidad))
    return 'La cantidad debe ser un entero mayor o igual a cero.';
  return null;
};

/**
 * Escaneo mágico del catálogo: foto de etiqueta o recibo, revisión editable y
 * alta masiva de repuestos ACC con su almacén de stock inicial.
 */
export default function CatalogScanModal({ onClose }: CatalogScanModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [result, setResult] = useState<CatalogScanResult | null>(null);
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [step, setStep] = useState<'scan' | 'review'>('scan');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const scanMutation = useScanCatalogImageMutation();
  const bulkMutation = useCreateCatalogItemsBulkMutation();
  const warehousesQuery = useWarehouses({ page: 1, pageSize: 100, soloActivos: true });
  const warehouses = warehousesQuery.data?.items ?? [];
  const saving = bulkMutation.isPending;
  const setPanelNode = useModalOverlay({
    isOpen: true,
    onClose,
    isPending: saving || scanning,
    labelledBy: 'catalog-scan-title',
  });

  useEffect(() => {
    if (!warehouseId && warehouses.length > 0) {
      const preferred = warehouses.find((warehouse) => warehouse.codigo === 'CENTRAL') ?? warehouses[0];
      setWarehouseId(String(preferred.id));
    }
  }, [warehouseId, warehouses]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    },
    [],
  );

  const replacePhoto = (nextFile: File): void => {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(nextFile);
    objectUrlRef.current = url;
    setPhotoUrl(url);
    setFile(nextFile);
  };

  const runScan = async (nextFile: File): Promise<void> => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    replacePhoto(nextFile);
    setScanError('');
    setSaveError('');
    setScanning(true);
    try {
      const read = await scanMutation.mutateAsync({ file: nextFile, signal: controller.signal });
      if (controller.signal.aborted) return;
      setResult(read);
      setDrafts(read.items.map(toDraft));
      setStep('review');
    } catch (error) {
      if (!controller.signal.aborted) setScanError(getApiErrorMessage(error));
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setScanning(false);
      }
    }
  };

  const selectFile = (nextFile: File | undefined): void => {
    if (!nextFile || scanning || saving) return;
    void runScan(nextFile);
  };

  const updateDraft = (id: string, patch: Partial<DraftItem>): void => {
    setDrafts((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  const removeDraft = (id: string): void => {
    setDrafts((current) => current.filter((item) => item.id !== id));
  };

  const invalidRows = drafts.filter((item) => draftError(item) !== null);
  const canSave = drafts.length > 0 && invalidRows.length === 0 && !saving;

  const save = (): void => {
    setSaveError('');
    const repeatedCode = drafts
      .map((item) => item.codigo.trim().toUpperCase())
      .find((code, index, codes) => code !== '' && codes.indexOf(code) !== index);
    if (repeatedCode) {
      setSaveError(`El código ${repeatedCode} está repetido en el lote. Corrígelo o quita una fila.`);
      return;
    }
    const payload = {
      warehouseId: warehouseId ? Number(warehouseId) : undefined,
      items: drafts.map((item) => ({
        nombre: item.nombre.trim(),
        codigo: item.codigo.trim() || null,
        descripcion: item.descripcion.trim() || null,
        precio: item.precio === '' ? 0 : Number(item.precio),
        cantidad: item.aPedido || item.cantidad === '' ? 0 : Number(item.cantidad),
        aPedido: item.aPedido,
        subcategoria: item.subcategoria || null,
        unidadMedida: item.unidadMedida,
      })),
    };
    const parsed = createCatalogItemsBulkSchema.safeParse(payload);
    if (!parsed.success) {
      setSaveError(parsed.error.issues[0]?.message ?? 'Revisa los productos detectados.');
      return;
    }
    bulkMutation.mutate(parsed.data, { onSuccess: onClose });
  };

  return createPortal(
    <div className="reference-modal-overlay inventory-modal-overlay">
      <button
        type="button"
        className="fixed inset-0 bg-[#18273c55] backdrop-blur-sm transition-opacity"
        aria-label="Cerrar escaneo de catálogo"
        onClick={() => {
          if (!saving) onClose();
        }}
      />
      <section
        ref={setPanelNode}
        className="reference-dialog catalog-scan-dialog relative flex max-h-[92vh] w-full flex-col overflow-hidden bg-white shadow-2xl"
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="catalog-scan-title"
      >
        <ModalHeader
          id="catalog-scan-title"
          title="Escaneo mágico de catálogo"
          description="Toma una foto de la etiqueta o del recibo y revisa los productos antes de agregarlos."
          onClose={onClose}
          closeLabel="Cerrar escaneo"
          closeDisabled={saving}
          badge={<Sparkles aria-hidden="true" />}
        />

        <div className="catalog-scan-body">
          {step === 'scan' && (
            <div className="space-y-4">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-brand-line bg-brand-pale/40 px-4 py-5 text-center text-sm font-semibold text-brand-primaryInk transition hover:border-brand-primary/50 hover:bg-brand-pale">
                  <Camera className="h-6 w-6" aria-hidden="true" />
                  <span>Tomar foto</span>
                  <small className="text-xs font-normal text-brand-muted">
                    Etiqueta o recibo
                  </small>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    aria-label="Tomar foto de la etiqueta o recibo"
                    className="sr-only"
                    onChange={(event) => {
                      selectFile(event.target.files?.[0]);
                      event.target.value = '';
                    }}
                  />
                </label>
                <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-brand-line bg-white px-4 py-5 text-center text-sm font-semibold text-brand-primaryInk transition hover:border-brand-primary/50 hover:bg-brand-pale/50">
                  <FileImage className="h-6 w-6" aria-hidden="true" />
                  <span>Elegir imagen</span>
                  <small className="text-xs font-normal text-brand-muted">JPG, PNG o WebP</small>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    aria-label="Elegir imagen de la etiqueta o recibo"
                    className="sr-only"
                    onChange={(event) => {
                      selectFile(event.target.files?.[0]);
                      event.target.value = '';
                    }}
                  />
                </label>
              </div>

              {photoUrl && file && (
                <div className="catalog-scan-photo flex flex-wrap items-center gap-3 rounded-xl border border-brand-line bg-white p-3">
                  <img
                    src={photoUrl}
                    alt="Foto de la etiqueta o recibo"
                    className="h-16 w-16 shrink-0 rounded-lg object-cover"
                  />
                  <div className="min-w-0 flex-1 basis-32">
                    <strong className="block break-all text-sm text-brand-ink">{file.name}</strong>
                    <small className="text-xs text-brand-muted">
                      {scanning ? 'Luna está leyendo la foto…' : 'Lectura terminada'}
                    </small>
                  </div>
                  {!scanning && (
                    <button
                      type="button"
                      className="rounded-lg border border-brand-line px-3 py-2 text-xs font-semibold text-brand-ink hover:bg-brand-pale"
                      onClick={() => void runScan(file)}
                    >
                      Reintentar lectura
                    </button>
                  )}
                </div>
              )}

              {scanning && (
                <p role="status" className="flex items-center gap-2 text-sm text-brand-muted">
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Luna está leyendo la foto…
                </p>
              )}

              {scanError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-brand-coral/30 bg-brand-coralPale px-3 py-2.5 text-sm text-brand-coralInk"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{scanError}</span>
                </div>
              )}
            </div>
          )}

          {step === 'review' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-semibold text-brand-primaryInk">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  {drafts.length === 1
                    ? '1 producto detectado'
                    : `${drafts.length} productos detectados`}
                </p>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setStep('scan');
                    setSaveError('');
                  }}
                  disabled={saving}
                >
                  Volver a escanear
                </button>
              </div>

              {result && result.advertencias.length > 0 && (
                <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {result.advertencias.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              )}

              <label className="block text-sm font-semibold text-brand-ink">
                Almacén del stock inicial
                <span className="flex items-center gap-2">
                  <Warehouse className="h-4 w-4 text-brand-muted" aria-hidden="true" />
                  <select
                    className={`${inputClassName} mt-1`}
                    value={warehouseId}
                    onChange={(event) => setWarehouseId(event.target.value)}
                    disabled={saving || warehouses.length === 0}
                    aria-label="Almacén del stock inicial"
                  >
                    {warehouses.length === 0 && <option value="">Almacén Central (automático)</option>}
                    {warehouses.map((warehouse) => (
                      <option key={warehouse.id} value={warehouse.id}>
                        {warehouse.codigo} · {warehouse.nombre}
                      </option>
                    ))}
                  </select>
                </span>
                {warehouses.length === 0 && (
                  <small className="mt-1 block text-xs font-normal text-brand-muted">
                    No hay almacenes activos. Si la instalación aún no tiene almacenes, se creará
                    Almacén Central al guardar stock.
                  </small>
                )}
              </label>

              <div className="space-y-3">
                {drafts.map((item, index) => {
                  const error = draftError(item);
                  return (
                    <fieldset
                      key={item.id}
                      className="rounded-xl border border-brand-line bg-white p-3"
                      aria-label={`Producto ${index + 1}`}
                    >
                      <legend className="px-1 text-xs font-semibold text-brand-muted">
                        Producto {index + 1}
                      </legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-xs font-medium text-brand-ink sm:col-span-2">
                          Nombre
                          <input
                            className={`${inputClassName} mt-1`}
                            value={item.nombre}
                            onChange={(event) =>
                              updateDraft(item.id, { nombre: event.target.value })
                            }
                            aria-label={`Nombre del producto ${index + 1}`}
                            aria-invalid={item.nombre.trim().length < 2}
                          />
                        </label>
                        <label className="text-xs font-medium text-brand-ink">
                          Código
                          <input
                            className={`${inputClassName} mt-1 uppercase`}
                            value={item.codigo}
                            onChange={(event) =>
                              updateDraft(item.id, { codigo: event.target.value.toUpperCase() })
                            }
                            aria-label={`Código del producto ${index + 1}`}
                          />
                        </label>
                        <label className="text-xs font-medium text-brand-ink">
                          Precio de venta
                          <input
                            className={`${inputClassName} mt-1`}
                            type="number"
                            min="0"
                            step="1"
                            value={item.precio}
                            onChange={(event) =>
                              updateDraft(item.id, { precio: event.target.value })
                            }
                            aria-label={`Precio del producto ${index + 1}`}
                          />
                          <small className="mt-1 block font-normal text-brand-muted">
                            {item.precio !== '' && Number.isFinite(Number(item.precio))
                              ? formatClp(Number(item.precio))
                              : 'Revisa el precio detectado; puede ser costo de compra.'}
                          </small>
                        </label>
                        <label className="text-xs font-medium text-brand-ink">
                          Cantidad / stock
                          <input
                            className={`${inputClassName} mt-1`}
                            type="number"
                            min="0"
                            step="1"
                            value={item.cantidad}
                            onChange={(event) =>
                              updateDraft(item.id, { cantidad: event.target.value })
                            }
                            disabled={item.aPedido}
                            aria-label={`Cantidad del producto ${index + 1}`}
                          />
                        </label>
                        <label className="text-xs font-medium text-brand-ink">
                          Subcategoría ACC
                          <select
                            className={`${inputClassName} mt-1`}
                            value={item.subcategoria}
                            onChange={(event) =>
                              updateDraft(item.id, {
                                subcategoria: event.target.value as CatalogAccSubcategory | '',
                              })
                            }
                            aria-label={`Subcategoría del producto ${index + 1}`}
                          >
                            <option value="">Sin subcategoría</option>
                            {CATALOG_ACC_SUBCATEGORIES.map((subcategory) => (
                              <option key={subcategory} value={subcategory}>
                                {CATALOG_ACC_SUBCATEGORY_LABELS[subcategory]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-xs font-medium text-brand-ink">
                          Unidad
                          <select
                            className={`${inputClassName} mt-1`}
                            value={item.unidadMedida}
                            onChange={(event) =>
                              updateDraft(item.id, {
                                unidadMedida: event.target.value as UnitMeasure,
                              })
                            }
                            aria-label={`Unidad del producto ${index + 1}`}
                          >
                            {UNIT_MEASURES.map((unit) => (
                              <option key={unit} value={unit}>
                                {UNIT_MEASURE_LABELS[unit]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex min-h-10 items-center gap-2 text-xs font-semibold text-brand-ink sm:col-span-2">
                          <input
                            type="checkbox"
                            checked={item.aPedido}
                            onChange={(event) =>
                              updateDraft(item.id, {
                                aPedido: event.target.checked,
                                ...(event.target.checked ? { cantidad: '' } : {}),
                              })
                            }
                            aria-label={`Producto ${index + 1} a pedido`}
                          />
                          A pedido (sin stock; se encarga al proveedor)
                        </label>
                        <label className="text-xs font-medium text-brand-ink sm:col-span-2">
                          Descripción
                          <input
                            className={`${inputClassName} mt-1`}
                            value={item.descripcion}
                            onChange={(event) =>
                              updateDraft(item.id, { descripcion: event.target.value })
                            }
                            aria-label={`Descripción del producto ${index + 1}`}
                          />
                        </label>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        {error ? (
                          <span className="text-xs text-brand-coralInk">{error}</span>
                        ) : (
                          <span className="text-xs text-brand-muted">
                            {item.aPedido ? 'Se creará como A pedido.' : 'Se creará En stock.'}
                          </span>
                        )}
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-brand-coralInk hover:bg-brand-coralPale"
                          onClick={() => removeDraft(item.id)}
                          aria-label={`Quitar producto ${index + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Quitar
                        </button>
                      </div>
                    </fieldset>
                  );
                })}
              </div>

              {drafts.length === 0 && (
                <p className="rounded-lg border border-brand-line bg-brand-pale/40 px-3 py-4 text-center text-sm text-brand-muted">
                  No se detectaron productos. Agrega uno manualmente o vuelve a escanear.
                </p>
              )}

              <button
                type="button"
                className="secondary-button"
                onClick={() => setDrafts((current) => [...current, blankDraft()])}
                disabled={saving}
              >
                <Plus aria-hidden="true" />
                Agregar producto manualmente
              </button>

              {saveError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-brand-coral/30 bg-brand-coralPale px-3 py-2.5 text-sm text-brand-coralInk"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{saveError}</span>
                </div>
              )}
              {bulkMutation.error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-brand-coral/30 bg-brand-coralPale px-3 py-2.5 text-sm text-brand-coralInk"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{getApiErrorMessage(bulkMutation.error)}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-brand-line bg-white px-6 py-4">
          <button
            type="button"
            className="rounded-lg border border-brand-line px-4 py-2 text-sm font-semibold text-brand-ink hover:bg-brand-pale"
            onClick={onClose}
            disabled={saving}
          >
            Cancelar
          </button>
          {step === 'review' && (
            <button
              type="button"
              className="catalog-scan-save"
              onClick={save}
              disabled={!canSave}
            >
              {bulkMutation.isPending
                ? 'Guardando…'
                : `Agregar ${drafts.length || ''} producto${drafts.length === 1 ? '' : 's'}`.trim()}
            </button>
          )}
        </footer>
      </section>
    </div>,
    document.body,
  );
}
