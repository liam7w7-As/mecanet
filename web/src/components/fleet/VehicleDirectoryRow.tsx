import { formatChilePatente } from '@unithor/shared';
import { Car, Eye, Pencil, Trash2 } from 'lucide-react';

import type { FleetVehicle } from '../../types/entities';
import type { ReactNode } from 'react';

interface Props {
  number: number;
  fleet?: FleetVehicle;
  plate: string;
  fotoUrl?: string | null;
  privateSubline?: ReactNode;
  name: string;
  categoryLabel?: string;
  /** Control editable de la categoría (píldora) en lugar del texto estático. */
  category?: ReactNode;
  reference?: string;
  owner: string;
  ownerLabel: string;
  facts: ReactNode;
  status: ReactNode;
  alerts?: ReactNode;
  detailFacts?: ReadonlyArray<{ label: string; value: string }>;
  /** Tinta la fila completa según el estado operativo (solo flota). */
  tone?: 'danger' | 'muted';
  /**
   * Cuando se entrega junto con `onOpenChange`, el desplegable pasa a modo
   * controlado para que el listado pueda mantener una sola fila abierta.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onOpen: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

/** The summary expands locally; embedded controls keep their own interaction. */
export default function VehicleDirectoryRow({ number, fleet, plate, fotoUrl, privateSubline, name, categoryLabel, category, reference, owner, ownerLabel, facts, status, alerts, detailFacts, tone, open, onOpenChange, onOpen, onEdit, onDelete }: Props) {
  const controlled = open !== undefined && onOpenChange !== undefined;
  const displayPlate = formatChilePatente(plate);

  const photo = fotoUrl
    ? <img src={fotoUrl} alt={displayPlate} loading="lazy" />
    : <Car aria-hidden="true" />;
  const actions = (
    <span className="park-actions">
      {onEdit && <button type="button" aria-label={`Editar ${displayPlate}`} title="Editar vehículo" onClick={onEdit}>
        <Pencil aria-hidden="true" />{fleet && 'Editar'}
      </button>}
      <button type="button" aria-label={`Abrir ficha de ${displayPlate}`} title="Ver ficha completa" onClick={onOpen}>
        <Eye aria-hidden="true" />{fleet && 'Ver ficha'}
      </button>
      {!fleet && onDelete && <button type="button" aria-label={`Eliminar ${displayPlate}`} title="Eliminar vehículo" onClick={onDelete}>
        <Trash2 aria-hidden="true" />
      </button>}
    </span>
  );
  return (
    <article className="park-row" data-tone={tone}>
      <details open={controlled ? open : undefined}>
        <summary
          className={fleet ? 'vehicle-directory-summary park-fleet-row' : 'park-workshop-row'}
          aria-label={`Desplegar resumen de ${displayPlate}`}
          onClick={controlled ? (event) => {
            if ((event.target as HTMLElement).closest('button, .fleet-status-control, .fleet-category-control')) return;
            event.preventDefault();
            onOpenChange(!open);
          } : undefined}
        >
          {fleet ? (
            <>
              <span data-label="Código">{fleet.codigoInterno || `#${number}`}</span>
              <span data-label="Patente">
                <span className="park-plate">{photo}<span>{displayPlate}</span>
                  {privateSubline && <small>{privateSubline}</small>}
                </span>
              </span>
              <span data-label="Marca">{fleet.marca || '—'}</span>
              <span data-label="Modelo">{fleet.modelo || '—'}</span>
              <span data-label="Año">{fleet.ano ?? '—'}</span>
              <span data-label="Color">{fleet.color || '—'}</span>
              <span data-label="Kilometraje">{fleet.kilometraje?.toLocaleString('es-CL') ?? '—'}</span>
              {actions}
              <span className="park-controls">
                {status}
                {category ?? (categoryLabel && <span>Rent a Car: {categoryLabel}</span>)}
                {alerts && <span>{alerts}</span>}
              </span>
            </>
          ) : (
            <>
              <span>#{number}</span>
              <span><strong>{displayPlate}</strong><small>{name}</small></span>
              <span><small>{ownerLabel}</small>{owner}</span>
              <span className="park-missing">{status}</span>
            </>
          )}
        </summary>
        <div className="park-expanded">
          {!fleet && <span className="park-plate">{photo}</span>}
          <div>
            {reference && <p>{reference}</p>}
            {fleet && <p><span>{ownerLabel}</span> · <span>{owner}</span></p>}
            {detailFacts ? <dl>
              {detailFacts.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl> : facts}
          </div>
          {fleet ? onDelete && <button type="button" className="park-delete" aria-label={`Eliminar ${displayPlate}`} onClick={onDelete}>
            <Trash2 aria-hidden="true" />Eliminar
          </button> : actions}
        </div>
      </details>
    </article>
  );
}
