import { calculateDpWorkQuote } from '@unithor/shared';
import { AlertCircle, LoaderCircle } from 'lucide-react';
import { useMemo, useState } from 'react';

import { useDpConfiguration } from '../../hooks/useDpConfiguration';
import { getApiErrorMessage } from '../../lib/api-error';
import { formatClp } from '../../lib/formatters';
import { useAuthStore } from '../../stores/auth.store';
import { canReadDpCatalog, canReadDpSettings } from '../settings/dp-configuration-ui';

import type { DpConfiguration } from '@unithor/shared';

type ZoneKey = 'frontal' | 'lateral' | 'superior' | 'trasera' | 'otras';

const ZONE_META: Record<ZoneKey, { label: string }> = {
  frontal: { label: 'Zona Frontal' },
  lateral: { label: 'Laterales y Puertas' },
  superior: { label: 'Techo y Superior' },
  trasera: { label: 'Zona Trasera' },
  otras: { label: 'Otras Piezas' },
};

const ZONE_ORDER: ZoneKey[] = ['frontal', 'lateral', 'superior', 'trasera', 'otras'];

function getPieceZone(pieceId: string, positionId: string): ZoneKey {
  if (pieceId === 'parachoque') {
    return positionId === 'R' ? 'trasera' : 'frontal';
  }
  if (pieceId === 'capo' || pieceId === 'guardafango') return 'frontal';
  if (
    pieceId === 'puerta' ||
    pieceId === 'pilar' ||
    pieceId === 'retrovisor' ||
    pieceId === 'moldura_guardafango' ||
    pieceId === 'panel_lateral' ||
    pieceId === 'lateral_pickup'
  ) {
    return 'lateral';
  }
  if (pieceId === 'techo' || pieceId === 'marco_superior') return 'superior';
  if (pieceId === 'porton' || pieceId === 'maletero' || pieceId === 'portalon') return 'trasera';
  return 'otras';
}

const factorLabel = (value: number) =>
  new Intl.NumberFormat('es-CL', { maximumFractionDigits: 3 }).format(value);

function previewPieceOpPrice(
  config: DpConfiguration,
  revision: number,
  bodyTypeId: string,
  sizeId: string,
  pieceId: string,
  positionId: string,
  operationId: string | undefined,
  damageLevelId?: string,
): number | null {
  if (!operationId) return null;
  try {
    const quote = calculateDpWorkQuote(
      config,
      {
        configurationRevision: revision,
        bodyTypeId,
        sizeId,
        scope: 'piece',
        pieceId,
        positionId,
        ...(damageLevelId ? { damageLevelId } : {}),
        operations: [{ operationId }],
      },
      revision,
    );
    return quote.precioUnitario;
  } catch {
    return null;
  }
}

interface DpCatalogExplorerProps {
  onOpenCalculator: (initial?: {
    bodyId?: string;
    sizeId?: string;
    pieceId?: string;
    positionId?: string;
    damageId?: string;
  }) => void;
  onOpenSettings: () => void;
}

export default function DpCatalogExplorer({
  onOpenCalculator,
  onOpenSettings,
}: DpCatalogExplorerProps) {
  const user = useAuthStore((state) => state.user);
  const allowed = canReadDpCatalog(user);
  const canEditSettings = canReadDpSettings(user);
  const query = useDpConfiguration('catalog', allowed);

  const [selectedBodyId, setSelectedBodyId] = useState('');
  const [selectedSizeId, setSelectedSizeId] = useState('');
  const [selectedDamageId, setSelectedDamageId] = useState('');
  const [selectedZone, setSelectedZone] = useState<'all' | ZoneKey>('all');
  const [search, setSearch] = useState('');

  const config = query.data?.configuration;
  const revision = query.data?.revision ?? 1;

  const bodies = useMemo(() => config?.bodyTypes.filter((b) => b.active) ?? [], [config]);
  const activeBody = useMemo(
    () => bodies.find((b) => b.id === selectedBodyId) ?? bodies[0],
    [bodies, selectedBodyId],
  );
  const sizes = useMemo(() => activeBody?.sizes.filter((s) => s.active) ?? [], [activeBody]);
  const activeSize = useMemo(
    () => sizes.find((s) => s.id === selectedSizeId) ?? sizes[0],
    [sizes, selectedSizeId],
  );
  const damageLevels = useMemo(() => config?.damageLevels.filter((d) => d.active) ?? [], [config]);
  const activeDamage = useMemo(
    () => damageLevels.find((d) => d.id === selectedDamageId) ?? damageLevels[0],
    [damageLevels, selectedDamageId],
  );

  // Operación representativa configurada para cada fórmula (pintura, reparación, desmontaje)
  const sampleOps = useMemo(() => {
    if (!config) return { painting: undefined, repair: undefined, dismantling: undefined };
    const findConfigured = (formula: 'painting' | 'repair' | 'dismantling') =>
      config.operations.find((op) => {
        if (!op.active || (op.scope !== 'piece' && op.scope !== 'additional')) return false;
        const table = config.tables.find((t) => t.id === op.tableId);
        return (
          table?.active &&
          table.formula === formula &&
          table.basePrice !== null &&
          op.multiplier !== null
        );
      })?.id;
    return {
      painting: findConfigured('painting'),
      repair: findConfigured('repair'),
      dismantling: findConfigured('dismantling'),
    };
  }, [config]);

  const groupedZones = useMemo(() => {
    if (!config || !activeBody || !activeSize) return [];
    const pieceMap = new Map(
      config.pieces.filter((p) => p.active).map((p) => [p.id, p.label]),
    );
    const term = search.trim().toLocaleLowerCase('es');

    const matchingRates = config.rates
      .filter(
        (rate) =>
          rate.active &&
          rate.bodyTypeId === activeBody.id &&
          pieceMap.has(rate.pieceId),
      )
      .map((rate) => {
        const pieceLabel = pieceMap.get(rate.pieceId) ?? rate.pieceId;
        const zone = getPieceZone(rate.pieceId, rate.positionId);
        return {
          ...rate,
          pieceLabel,
          zone,
          paintPrice: previewPieceOpPrice(
            config,
            revision,
            activeBody.id,
            activeSize.id,
            rate.pieceId,
            rate.positionId,
            sampleOps.painting,
          ),
          repairPrice: previewPieceOpPrice(
            config,
            revision,
            activeBody.id,
            activeSize.id,
            rate.pieceId,
            rate.positionId,
            sampleOps.repair,
            activeDamage?.id,
          ),
          dismantlePrice: previewPieceOpPrice(
            config,
            revision,
            activeBody.id,
            activeSize.id,
            rate.pieceId,
            rate.positionId,
            sampleOps.dismantling,
          ),
        };
      })
      .filter((entry) => {
        if (selectedZone !== 'all' && entry.zone !== selectedZone) return false;
        if (!term) return true;
        return `${entry.pieceLabel} ${entry.positionLabel}`
          .toLocaleLowerCase('es')
          .includes(term);
      });

    return ZONE_ORDER.map((zoneKey) => ({
      zone: zoneKey,
      label: ZONE_META[zoneKey].label,
      items: matchingRates.filter((entry) => entry.zone === zoneKey),
    })).filter((group) => group.items.length > 0);
  }, [config, activeBody, activeSize, activeDamage, revision, sampleOps, search, selectedZone]);

  const specialOperations = useMemo(() => {
    if (!config) return [];
    const term = search.trim().toLocaleLowerCase('es');
    return config.operations
      .filter(
        (op) =>
          op.active &&
          (op.scope === 'global' || op.scope === 'additional') &&
          (!term || op.label.toLocaleLowerCase('es').includes(term)),
      )
      .map((op) => {
        const table = config.tables.find((t) => t.id === op.tableId);
        const configured = Boolean(table?.active && table.basePrice !== null && op.multiplier !== null);
        const netPrice = configured ? table!.basePrice! * op.multiplier! : null;
        return {
          id: op.id,
          label: op.label,
          scope: op.scope === 'global' ? 'Global' : 'Adicional',
          netPrice,
          configured,
        };
      });
  }, [config, search]);

  const stats = useMemo(() => {
    const allOps = config?.operations.filter((o) => o.active) ?? [];
    const configuredOps = allOps.filter((op) => {
      const table = config?.tables.find((t) => t.id === op.tableId);
      return Boolean(table?.active && table.basePrice !== null && op.multiplier !== null);
    }).length;
    const totalPieces = groupedZones.reduce((acc, g) => acc + g.items.length, 0);
    return {
      totalPieces,
      configuredOps,
      pendingOps: allOps.length - configuredOps,
    };
  }, [config, groupedZones]);

  if (!allowed) {
    return (
      <div className="rounded-2xl border border-brand-line bg-white p-6 text-sm text-brand-coralInk" role="alert">
        Sin permiso para consultar tarifas D&amp;P.
      </div>
    );
  }

  if (query.isPending) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-brand-line bg-white py-14 text-sm text-brand-muted" role="status">
        <LoaderCircle className="h-5 w-5 animate-spin text-brand-primaryInk" aria-hidden="true" />
        Cargando tarifas D&amp;P…
      </div>
    );
  }

  if (!config) {
    return (
      <div className="flex items-center justify-between gap-4 rounded-2xl border border-brand-coral/30 bg-brand-coralPale p-4 text-sm text-brand-coralInk" role="alert">
        <span className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {getApiErrorMessage(query.error, 'Error al cargar tarifas D&P.')}
        </span>
        <button
          type="button"
          className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-brand-ink shadow-2xs"
          onClick={() => void query.refetch()}
        >
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <div className="catalog-dp" data-testid="dp-catalog-explorer">
      <div className="catalog-dp-tools">
        <label className="catalog-search">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filtrar pieza o servicio…"
            aria-label="Filtrar piezas D&P"
          />
        </label>
        <button
          type="button"
          className="catalog-primary"
          onClick={() =>
            onOpenCalculator({
              bodyId: activeBody?.id,
              sizeId: activeSize?.id,
              damageId: activeDamage?.id,
            })
          }
        >
          Calculadora
        </button>
        {canEditSettings && (
          <button type="button" onClick={onOpenSettings}>
            Editar tarifas
          </button>
        )}
      </div>

      <div className="catalog-dp-filters">
        <div className="catalog-dp-options" role="group" aria-label="Carrocería D&P">
          <span>Carrocería</span>
          {bodies.map((body) => (
            <button
              key={body.id}
              type="button"
              aria-pressed={activeBody?.id === body.id}
              onClick={() => {
                setSelectedBodyId(body.id);
                setSelectedSizeId('');
              }}
            >
              {body.label}
            </button>
          ))}
        </div>
        <div className="catalog-dp-options" role="group" aria-label="Tamaño D&P">
          <span>Tamaño</span>
          {sizes.map((size) => (
            <button
              key={size.id}
              type="button"
              aria-pressed={activeSize?.id === size.id}
              onClick={() => setSelectedSizeId(size.id)}
            >
              {size.label}
            </button>
          ))}
        </div>
        <div className="catalog-dp-options" role="group" aria-label="Daño referencia D&P">
          <span>Daño</span>
          {damageLevels.map((level) => (
            <button
              key={level.id}
              type="button"
              aria-pressed={activeDamage?.id === level.id}
              onClick={() => setSelectedDamageId(level.id)}
            >
              {level.label}
            </button>
          ))}
        </div>
        <div className="catalog-dp-options" role="group" aria-label="Zonas del vehículo">
          <button
            type="button"
            aria-pressed={selectedZone === 'all'}
            onClick={() => setSelectedZone('all')}
          >
            Todas las zonas
          </button>
          {ZONE_ORDER.filter((zone) => zone !== 'otras' || groupedZones.some((g) => g.zone === 'otras')).map(
            (zone) => (
              <button
                key={zone}
                type="button"
                aria-pressed={selectedZone === zone}
                onClick={() => setSelectedZone(zone)}
              >
                {ZONE_META[zone].label}
              </button>
            ),
          )}
        </div>
      </div>

      <dl className="catalog-dp-summary">
        <div>
          <dt>Carrocería / Tamaño</dt>
          <dd>
            {activeBody?.label ?? '—'} · {activeSize?.label ?? '—'}{' '}
            {activeSize ? `(×${factorLabel(activeSize.factor)})` : ''}
          </dd>
        </div>
        <div>
          <dt>Piezas mostradas</dt>
          <dd>{stats.totalPieces}</dd>
        </div>
        <div>
          <dt>Operaciones activas</dt>
          <dd>
            {stats.configuredOps} listas{' '}
            {stats.pendingOps > 0 && (
              <span className="catalog-availability catalog-availability--low">{stats.pendingOps} pend.</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Tarifario vigente</dt>
          <dd>Versión {revision}</dd>
        </div>
      </dl>

      {groupedZones.length === 0 && (
        <div className="inventory-empty" role="status">Sin piezas para los filtros seleccionados.</div>
      )}
      {groupedZones.map((group) => (
        <section key={group.zone}>
          <div className="catalog-zone-heading">
            <h2>{group.label}</h2>
            <span className="catalog-division">{group.items.length}</span>
          </div>
          <div className="catalog-directory">
            {group.items.map((item) => (
              <article key={`${item.pieceId}:${item.positionId}`} className="catalog-row">
                <div>
                  <h3>{item.pieceLabel}</h3>
                  <small>{item.positionLabel}</small>
                </div>
                <div>
                  <small>Pintura</small>
                  {item.paintPrice !== null ? formatClp(item.paintPrice) : 'Pend.'}
                </div>
                <div>
                  <small>Rep. {activeDamage?.label ?? 'D1'}</small>
                  {item.repairPrice !== null ? formatClp(item.repairPrice) : 'Pend.'}
                </div>
                <div>
                  <small>Desm.</small>
                  {item.dismantlePrice !== null ? formatClp(item.dismantlePrice) : 'Pend.'}
                </div>
                <div className="catalog-row-actions">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCalculator({
                        bodyId: activeBody?.id,
                        sizeId: activeSize?.id,
                        pieceId: item.pieceId,
                        positionId: item.positionId,
                        damageId: activeDamage?.id,
                      })
                    }
                    title="Simular combinación en calculadora"
                  >
                    Simular
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}

      {specialOperations.length > 0 && (
        <section>
          <div className="catalog-zone-heading">
            <h2>Servicios Globales y Adicionales</h2>
          </div>
          <div className="catalog-directory">
            {specialOperations.map((op) => (
              <article key={op.id} className="catalog-row catalog-service-row">
                <div>
                  <h3>{op.label}</h3>
                  <small>{op.scope}</small>
                </div>
                <div>
                  {op.configured ? (
                    <><small>Precio neto</small>{formatClp(op.netPrice!)}</>
                  ) : (
                    <span className="catalog-availability catalog-availability--low">Tarifa pendiente</span>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
