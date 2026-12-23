import {
  CATALOG_ACC_SUBCATEGORIES,
  CATALOG_ACC_SUBCATEGORY_LABELS,
  UNIT_MEASURE_LABELS,
} from '@unithor/shared';
import { AlertCircle, Boxes, FileText, PackageOpen, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import CatalogItemDetailModal from '../../components/catalog/CatalogItemDetailModal';
import CatalogItemModal from '../../components/catalog/CatalogItemModal';
import { CatalogProductThumbnail } from '../../components/catalog/CatalogProductGallery';
import CatalogScanModal from '../../components/catalog/CatalogScanModal';
import DpCatalogExplorer from '../../components/catalog/DpCatalogExplorer';
import DpCatalogPanel from '../../components/catalog/DpCatalogPanel';
import StockAdjustmentModal from '../../components/catalog/StockAdjustmentModal';
import ImportModal from '../../components/common/ImportModal';
import ListExportButtons from '../../components/common/ListExportButtons';
import ModalHeader from '../../components/common/ModalHeader';
import Pagination from '../../components/common/Pagination';
import { canReadDpSettings } from '../../components/settings/dp-configuration-ui';
import DpConfigurationPanel from '../../components/settings/DpConfigurationPanel';
import {
  useCatalogItems,
  useDeleteCatalogItemMutation,
  useUpdateCatalogItemMutation,
} from '../../hooks/useCatalog';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useModalOverlay } from '../../hooks/useModalOverlay';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { hasUserPermission } from '../../lib/permissions';
import { useAuthStore } from '../../stores/auth.store';

import type { CatalogItem } from '../../types/entities';
import type {
  CatalogAccSubcategory,
  CatalogDivision,
  CatalogSubtype,
  CatalogType,
} from '@unithor/shared';

type CatalogTab = 'all' | CatalogDivision | CatalogType;

interface DpInitialSelection {
  bodyId?: string;
  sizeId?: string;
  pieceId?: string;
  positionId?: string;
  damageId?: string;
}

const PAGE_SIZE = 20;

const divisionTabs: Array<{ value: CatalogTab; label: string; shortLabel: string }> = [
  { value: 'all', label: 'Todos', shortLabel: 'Todos' },
  { value: 'DP', label: 'D&P (Carrocería / Pintura)', shortLabel: 'D&P · Carrocería' },
  { value: 'ACC', label: 'ACC (Repuestos / Accesorios)', shortLabel: 'ACC · Repuestos' },
  { value: 'MEC', label: 'MEC (Mecánica)', shortLabel: 'MEC · Mecánica' },
];

const StockLevelBar = ({ stock, stockMinimo }: { stock: number; stockMinimo: number }) => {
  const target = Math.max(stockMinimo * 2, stock, 10);
  const pct = Math.min(100, Math.round((stock / target) * 100));
  const color =
    stock === 0
      ? 'bg-rose-500'
      : stock <= stockMinimo || stock <= 5
        ? 'bg-amber-500'
        : 'bg-emerald-500';
  return (
    <div className="mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
      <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
};

const AvailabilityBadge = ({ item }: { item: CatalogItem }) => {
  if (item.division === 'DP') {
    return (
      <span className="catalog-availability catalog-availability--service">
        {item.horasHombreEstandar ?? 0} hrs
      </span>
    );
  }

  if (item.division === 'ACC' || item.tipo === 'parte') {
    if (item.subtipo === 'a_pedido') {
      return (
        <span className="catalog-availability catalog-availability--order">
          A pedido
        </span>
      );
    }
    if (item.stock === 0) {
      return (
        <div>
          <span className="catalog-availability catalog-availability--empty">Sin stock</span>
          <StockLevelBar stock={item.stock} stockMinimo={item.stockMinimo} />
        </div>
      );
    }
    if (item.stock <= item.stockMinimo || item.stock <= 5) {
      return (
        <div>
          <span className="catalog-availability catalog-availability--low">
            Crítico · {item.stock}
          </span>
          <StockLevelBar stock={item.stock} stockMinimo={item.stockMinimo} />
        </div>
      );
    }
    return (
      <div>
        <span className="catalog-availability catalog-availability--available">
          {item.stock} unidades
        </span>
        <StockLevelBar stock={item.stock} stockMinimo={item.stockMinimo} />
      </div>
    );
  }

  if (item.subtipo === 'especifico' || item.tipo === 'especifico') {
    return (
      <span className="catalog-availability catalog-availability--low">
        Diagnóstico
      </span>
    );
  }

  return (
    <span className="catalog-availability catalog-availability--service">
      {item.horasHombreEstandar ? `${item.horasHombreEstandar} hrs` : 'Servicio'}
    </span>
  );
};

const CatalogSkeleton = () => (
  <div aria-label="Cargando catálogo">
    {Array.from({ length: 6 }, (_, index) => (
      <div key={index} className="inventory-row-skeleton animate-pulse">
        <span />
        <span />
        <span />
      </div>
    ))}
  </div>
);

export const CatalogPage = () => {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<CatalogTab>('all');
  const [accSubtype, setAccSubtype] = useState<'all' | 'en_stock' | 'a_pedido'>('all');
  const [accSubcategoria, setAccSubcategoria] = useState<'all' | CatalogAccSubcategory>('all');
  const [mecSubtype, setMecSubtype] = useState<'all' | 'estandar' | 'especifico'>('all');
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [page, setPage] = useState(1);
  const [detailItem, setDetailItem] = useState<CatalogItem | null>(null);
  const [formItem, setFormItem] = useState<CatalogItem | null | undefined>(undefined);
  const [stockItem, setStockItem] = useState<CatalogItem | null>(null);
  const [deleteItem, setDeleteItem] = useState<CatalogItem | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [dpCalculatorInitial, setDpCalculatorInitial] = useState<DpInitialSelection | null>(null);
  const [dpSettingsOpen, setDpSettingsOpen] = useState(false);

  const debouncedSearch = useDebouncedValue(search, 350);
  const user = useAuthStore((state) => state.user);

  const isDpTab = tab === 'DP';

  const resolvedDivision: CatalogDivision | undefined =
    tab === 'ACC' || tab === 'parte' ? 'ACC' : tab === 'MEC' ? 'MEC' : undefined;

  const resolvedTipo: CatalogType | undefined =
    tab === 'estandar'
      ? 'estandar'
      : tab === 'parte'
        ? 'parte'
        : tab === 'especifico'
          ? 'especifico'
          : undefined;

  const resolvedSubtipo: CatalogSubtype | undefined =
    resolvedDivision === 'ACC' && accSubtype !== 'all'
      ? accSubtype
      : resolvedDivision === 'MEC' && mecSubtype !== 'all'
        ? mecSubtype
        : undefined;

  const filters = {
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    division: resolvedDivision,
    tipo: resolvedTipo,
    subtipo: resolvedSubtipo,
    subcategoria:
      resolvedDivision === 'ACC' && accSubcategoria !== 'all' ? accSubcategoria : undefined,
    soloConStock: (resolvedDivision === 'ACC' || resolvedTipo === 'parte') && onlyInStock ? true : undefined,
  } satisfies Parameters<typeof useCatalogItems>[0];

  const catalogQuery = useCatalogItems(filters, !isDpTab);
  const deleteMutation = useDeleteCatalogItemMutation();
  const subcategoryMutation = useUpdateCatalogItemMutation();

  const canCreate = Boolean(
    user &&
      (hasUserPermission(user, 'taller', 'create') || hasUserPermission(user, 'admin', 'create')),
  );
  const canEdit = Boolean(
    user &&
      (hasUserPermission(user, 'taller', 'update') || hasUserPermission(user, 'admin', 'update')),
  );
  const canDelete = Boolean(
    user &&
      (hasUserPermission(user, 'taller', 'delete') || hasUserPermission(user, 'admin', 'delete')),
  );
  const canImport = Boolean(
    user &&
      (hasUserPermission(user, 'taller', 'import') || hasUserPermission(user, 'admin', 'import')),
  );
  const canViewInventory = Boolean(user && hasUserPermission(user, 'almacen', 'read'));
  const canAdjustStock =
    canViewInventory && Boolean(user && user.role !== 'bodeguero' && hasUserPermission(user, 'almacen', 'create'));

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, tab, accSubtype, accSubcategoria, mecSubtype, onlyInStock]);

  const selectTab = (nextTab: CatalogTab): void => {
    setTab(nextTab);
    if (nextTab !== 'ACC' && nextTab !== 'parte') {
      setOnlyInStock(false);
      setAccSubtype('all');
      setAccSubcategoria('all');
    }
    if (nextTab !== 'MEC') {
      setMecSubtype('all');
    }
  };

  const pageStats = useMemo(() => {
    const rows = catalogQuery.data?.items ?? [];
    const lowOrEmpty = rows.filter(
      (i) =>
        (i.division === 'ACC' || i.tipo === 'parte') &&
        i.subtipo !== 'a_pedido' &&
        (i.stock === 0 || i.stock <= i.stockMinimo || i.stock <= 5),
    ).length;
    const onOrder = rows.filter(
      (i) => (i.division === 'ACC' || i.tipo === 'parte') && i.subtipo === 'a_pedido',
    ).length;
    const specific = rows.filter(
      (i) => i.subtipo === 'especifico' || i.tipo === 'especifico',
    ).length;
    return { lowOrEmpty, onOrder, specific };
  }, [catalogQuery.data?.items]);

  const confirmDelete = (): void => {
    if (!deleteItem || !canDelete || deleteMutation.isPending) return;
    deleteMutation.mutate(deleteItem.id, {
      onSuccess: () => {
        if (detailItem?.id === deleteItem.id) setDetailItem(null);
        setDeleteItem(null);
      },
    });
  };

  return (
    <div className="workspace-page workspace-catalog inventory-module min-w-0">
      <header className="inventory-page-heading">
        <div className="catalog-page-heading-copy">
          <h1>Catálogo</h1>
        </div>
        {canReadDpSettings(user) && (
          <div className="catalog-heading-actions" aria-label="Herramientas D&P">
            <button
              type="button"
              className="inventory-secondary"
              onClick={() => setDpSettingsOpen(true)}
              aria-label="Configurar D&P"
              title="Configurar D&P"
            >
              <span className="catalog-heading-action-label">Configurar D&P</span>
            </button>
          </div>
        )}
      </header>

      <div className="catalog-controls">
        <div className="catalog-tabs" role="tablist" aria-label="Filtrar catálogo por división">
          {divisionTabs.map((entry) => (
            <button
              key={entry.value}
              type="button"
              role="tab"
              aria-label={entry.label}
              title={entry.label}
              aria-selected={tab === entry.value}
              onClick={(event) => {
                event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
                selectTab(entry.value);
              }}
            >
              {entry.shortLabel}
            </button>
          ))}
        </div>

        {!isDpTab && (
          <>
            <div className="catalog-toolbar">
              <label className="catalog-search">
                <span className="sr-only">Buscar en catálogo</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar por nombre o código…"
                />
              </label>
              {canImport && (
                <button type="button" onClick={() => setImportOpen(true)}>
                  Importar
                </button>
              )}
              {canCreate && (
                <>
                  <button type="button" onClick={() => setScanOpen(true)}>
                    Escaneo mágico
                  </button>
                  <button type="button" className="catalog-primary" onClick={() => setFormItem(null)}>
                    Nuevo item
                  </button>
                </>
              )}
            </div>
            <div className="catalog-results-bar">
              <p role="status">
                {catalogQuery.isPending ? 'Cargando…' : `${catalogQuery.data?.total ?? 0} ítems`}
              </p>
              <ListExportButtons
                className="catalog-exports"
                target="catalog"
                filters={filters}
                disabled={catalogQuery.isPending || catalogQuery.isError}
              />
            </div>
          </>
        )}
      </div>

      {isDpTab ? (
        <DpCatalogExplorer
          onOpenCalculator={(initial) => setDpCalculatorInitial(initial ?? {})}
          onOpenSettings={() => setDpSettingsOpen(true)}
        />
      ) : (
        <>
          {(tab === 'ACC' || tab === 'parte') && (
            <div className="catalog-subfilters" role="group" aria-label="Filtros de repuestos">
              <button type="button" aria-pressed={accSubtype === 'all'} onClick={() => setAccSubtype('all')}>
                Todos
              </button>
              <button type="button" aria-pressed={accSubtype === 'en_stock'} onClick={() => setAccSubtype('en_stock')}>
                En stock
              </button>
              <button
                type="button"
                aria-pressed={accSubtype === 'a_pedido'}
                aria-label="A pedido (por encargo)"
                onClick={() => setAccSubtype('a_pedido')}
              >
                A pedido
              </button>
              <label className="catalog-subcategory-filter">
                <span className="sr-only">Subcategoría ACC</span>
                <select
                  value={accSubcategoria}
                  onChange={(event) =>
                    setAccSubcategoria(event.target.value as 'all' | CatalogAccSubcategory)
                  }
                  aria-label="Filtrar por subcategoría ACC"
                >
                  <option value="all">Todas las subcategorías</option>
                  {CATALOG_ACC_SUBCATEGORIES.map((subcategory) => (
                    <option key={subcategory} value={subcategory}>
                      {CATALOG_ACC_SUBCATEGORY_LABELS[subcategory]}
                    </option>
                  ))}
                </select>
              </label>
              {accSubtype !== 'a_pedido' && (
                <label className="catalog-stock-filter">
                  <input
                    type="checkbox"
                    checked={onlyInStock}
                    onChange={(event) => setOnlyInStock(event.target.checked)}
                  />
                  Solo con stock disponible
                </label>
              )}
            </div>
          )}

          {tab === 'MEC' && (
            <div className="catalog-subfilters" role="group" aria-label="Filtros de mecánica">
              <button type="button" aria-pressed={mecSubtype === 'all'} onClick={() => setMecSubtype('all')}>
                Todos
              </button>
              <button type="button" aria-pressed={mecSubtype === 'estandar'} onClick={() => setMecSubtype('estandar')}>
                Estándar
              </button>
              <button type="button" aria-pressed={mecSubtype === 'especifico'} onClick={() => setMecSubtype('especifico')}>
                Diagnóstico
              </button>
            </div>
          )}

          {!catalogQuery.isPending && (
            <div className="catalog-stats">
              {pageStats.lowOrEmpty > 0 && tab !== 'MEC' && (
                <span className="catalog-availability catalog-availability--low">
                  {pageStats.lowOrEmpty} stock bajo
                </span>
              )}
              {pageStats.onOrder > 0 && tab !== 'MEC' && (
                <span className="catalog-availability catalog-availability--order">
                  {pageStats.onOrder} a pedido
                </span>
              )}
              {pageStats.specific > 0 && tab !== 'ACC' && (
                <span className="catalog-division">
                  {pageStats.specific} diagnóstico
                </span>
              )}
            </div>
          )}

          <section
            className="catalog-directory"
            aria-label="Listado de catálogo"
            aria-busy={catalogQuery.isFetching}
          >
            {(catalogQuery.isError || deleteMutation.isError) && (
              <div className="inventory-alert" role="alert">
                <AlertCircle aria-hidden="true" />
                {getApiErrorMessage(catalogQuery.error ?? deleteMutation.error)}
              </div>
            )}

            {catalogQuery.isPending ? (
              <CatalogSkeleton />
            ) : (
              catalogQuery.data?.items.map((item, index) => {
                const isDP = item.division === 'DP';
                const isACC = item.division === 'ACC' || item.tipo === 'parte';
                const isSpecific = !isDP && !isACC && (item.subtipo === 'especifico' || item.tipo === 'especifico');

                const divisionLabel = isDP ? 'D&P' : isACC ? 'ACC' : 'MEC';
                const rowNumber = (page - 1) * PAGE_SIZE + index + 1;
                const subtipoLabel = isDP
                  ? 'D&P'
                  : isACC
                    ? item.subtipo === 'a_pedido'
                      ? 'A pedido'
                      : 'En stock'
                    : isSpecific
                      ? 'Diagnóstico'
                      : 'Estándar';

                return (
                  <article
                    key={item.id}
                    className="catalog-row"
                    data-catalog-type={item.tipo}
                    data-catalog-division={item.division ?? (isACC ? 'ACC' : isDP ? 'DP' : 'MEC')}
                    onClick={() => setDetailItem(item)}
                  >
                    <button
                      type="button"
                      className="catalog-record"
                      onClick={() => setDetailItem(item)}
                      aria-label={'Ver detalle de ' + item.nombre}
                    >
                      {isACC && item.imagenPrincipal && <CatalogProductThumbnail image={item.imagenPrincipal} />}
                      <span>
                        <span className="catalog-number" aria-label={`Registro ${rowNumber}`}>{rowNumber}</span>
                        <span>{item.nombre}</span>
                        <small>{item.codigo ?? 'SIN CÓDIGO'}</small>
                      </span>
                    </button>

                    <div className="catalog-kind">
                      <span className="catalog-division">{divisionLabel}</span> {subtipoLabel}
                      <small>{UNIT_MEASURE_LABELS[item.unidadMedida]}</small>
                      {isACC && (
                        <select
                          className="catalog-subcategory-select"
                          value={item.subcategoria ?? ''}
                          disabled={!canEdit || subcategoryMutation.isPending}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) => {
                            const value = event.target.value as CatalogAccSubcategory | '';
                            subcategoryMutation.mutate({
                              id: item.id,
                              data: { subcategoria: value || null },
                            });
                          }}
                          aria-label={`Subcategoría de ${item.nombre}`}
                          title="Subcategoría ACC"
                        >
                          <option value="">Sin subcategoría</option>
                          {CATALOG_ACC_SUBCATEGORIES.map((subcategory) => (
                            <option key={subcategory} value={subcategory}>
                              {CATALOG_ACC_SUBCATEGORY_LABELS[subcategory]}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div>
                      <small>Precio neto</small>
                      {isSpecific ? (
                        <div>
                          <strong className="text-xs text-amber-800">Por diagnosticar</strong>
                          <small className="block text-[10px] text-brand-muted">
                            {formatClp(item.precio)} ref
                          </small>
                        </div>
                      ) : (
                        <strong>{formatClp(item.precio)}</strong>
                      )}
                    </div>
                    <div data-testid={'stock-' + item.id}>
                      <small>{isACC ? 'Disponibilidad' : 'Tiempo / Modo'}</small>
                      <AvailabilityBadge item={item} />
                      {isACC &&
                        item.subtipo !== 'a_pedido' &&
                        (item.stockPorAlmacen?.length ?? 0) > 0 && (
                          <small
                            className="catalog-stock-warehouses"
                            data-testid={`stock-por-almacen-${item.id}`}
                          >
                            {item.stockPorAlmacen!
                              .map((balance) => `${balance.codigo}: ${balance.cantidad}`)
                              .join(' · ')}
                          </small>
                        )}
                    </div>

                    <div className="catalog-row-actions" onClick={(event) => event.stopPropagation()}>
                      <button
                        type="button"
                        aria-label={'Abrir ficha de ' + item.nombre}
                        title="Ver ficha"
                        onClick={() => setDetailItem(item)}
                      >
                        <FileText aria-hidden="true" />
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          aria-label={'Editar ' + item.nombre}
                          title="Editar"
                          onClick={() => setFormItem(item)}
                        >
                          <Pencil aria-hidden="true" />
                        </button>
                      )}
                      {canAdjustStock && isACC && item.subtipo !== 'a_pedido' && (
                        <button
                          type="button"
                          aria-label={'Ajustar stock de ' + item.nombre}
                          title="Registrar movimiento de stock"
                          onClick={() => setStockItem(item)}
                        >
                          <Boxes aria-hidden="true" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          className="catalog-delete-action"
                          aria-label={'Eliminar ' + item.nombre}
                          title="Eliminar"
                          onClick={() => {
                            deleteMutation.reset();
                            setDeleteItem(item);
                          }}
                        >
                          <Trash2 aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}

            {!catalogQuery.isPending && catalogQuery.data?.items.length === 0 && (
              <div className="inventory-empty">
                <PackageOpen aria-hidden="true" />
                <h2>Sin resultados</h2>
              </div>
            )}

            <div className="catalog-pagination">
              {(catalogQuery.data?.totalPages ?? 0) > 1 || page > 1 ? (
                <Pagination
                  page={page}
                  totalPages={catalogQuery.data?.totalPages ?? 0}
                  total={catalogQuery.data?.total ?? 0}
                  onPageChange={setPage}
                />
              ) : (
                <p>{catalogQuery.data?.total ?? 0} {catalogQuery.data?.total === 1 ? 'registro' : 'registros'}</p>
              )}
            </div>
          </section>
        </>
      )}

      {detailItem && (
        <CatalogItemDetailModal
          item={detailItem}
          canAdjustStock={canAdjustStock}
          canViewInventory={canViewInventory}
          onClose={() => setDetailItem(null)}
          onAdjustStock={() => {
            setStockItem(detailItem);
            setDetailItem(null);
          }}
        />
      )}

      {formItem !== undefined && (
        <CatalogItemModal
          item={formItem}
          defaultDivision={tab === 'ACC' || tab === 'parte' ? 'ACC' : 'MEC'}
          onClose={() => setFormItem(undefined)}
        />
      )}

      {stockItem && <StockAdjustmentModal item={stockItem} onClose={() => setStockItem(null)} />}

      {importOpen && <ImportModal target="catalog" onClose={() => setImportOpen(false)} />}
      {scanOpen && <CatalogScanModal onClose={() => setScanOpen(false)} />}
      {dpCalculatorInitial && (
        <DpCatalogPanel
          key={JSON.stringify(dpCalculatorInitial)}
          initialSelection={dpCalculatorInitial}
          onClose={() => setDpCalculatorInitial(null)}
        />
      )}
      {dpSettingsOpen && <DpConfigurationPanel onClose={() => setDpSettingsOpen(false)} />}

      {deleteItem && (
        <CatalogDeleteDialog
          item={deleteItem}
          pending={deleteMutation.isPending}
          error={deleteMutation.error}
          onClose={() => setDeleteItem(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  );
};

interface CatalogDeleteDialogProps {
  item: CatalogItem;
  pending: boolean;
  error: unknown;
  onClose: () => void;
  onConfirm: () => void;
}

const CatalogDeleteDialog = ({
  item,
  pending,
  error,
  onClose,
  onConfirm,
}: CatalogDeleteDialogProps) => {
  const overlay = useModalOverlay({ isOpen: true, onClose, isPending: pending });
  return createPortal(
    <div className="reception-edit-overlay reference-modal-overlay">
      <button
        type="button"
        className="reception-edit-backdrop"
        aria-label="Cancelar eliminación"
        tabIndex={-1}
        disabled={pending}
        onClick={onClose}
      />
      <section
        ref={overlay}
        className="reception-edit-dialog reference-dialog catalog-delete-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-dialog-title"
        tabIndex={-1}
      >
        <ModalHeader
          id="delete-dialog-title"
          title="¿Eliminar ítem del catálogo?"
          badge={<Trash2 aria-hidden="true" />}
          tone="warning"
          onClose={onClose}
          closeDisabled={pending}
        />
        <div className="reception-edit-body">
          <p className="mt-2 text-sm text-brand-muted">
            Se eliminará <strong className="text-brand-ink">{item.nombre}</strong> (
            {item.codigo ?? 'Sin código'}).
          </p>
          {Boolean(error) && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-brand-coral/30 bg-brand-coralPale p-3 text-xs text-brand-coralInk"
            >
              {getApiErrorMessage(error)}
            </div>
          )}
        </div>
        <div className="reference-dialog-footer">
          <button
            type="button"
            className="secondary-button"
            onClick={onClose}
            disabled={pending}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={onConfirm}
            disabled={pending}
          >
            {pending ? 'Eliminando…' : 'Sí, eliminar'}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
};

export default CatalogPage;
