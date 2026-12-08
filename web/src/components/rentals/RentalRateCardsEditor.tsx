import { rentalRateGroupLabel, RENTAL_VEHICLE_SIZES } from '@unithor/shared';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';

import CurrencyInput from '../common/CurrencyInput';

import type { RentalConfiguration, RentalRateCard } from '@unithor/shared';

interface Props {
  configuration: RentalConfiguration;
  edit: (update: (configuration: RentalConfiguration) => void) => void;
  disabled: boolean;
  onDiscard?: () => void;
}

const newRateCard = (): RentalRateCard => ({
  id: `tarifa-${crypto.randomUUID()}`,
  nombre: '',
  descripcion: '',
  activa: true,
  prioridad: 100,
  tipoVehiculo: '',
  tamano: null,
  precioDiario: 0,
  conceptos: {},
  incluidos: [],
});

const copyRateCard = (card: RentalRateCard): RentalRateCard => ({
  ...structuredClone(card),
  id: `tarifa-${crypto.randomUUID()}`,
  nombre: `${card.nombre} (copia)`,
});

/** Edits named central rate cards. Prices left blank inherit the concept catalog. */
export default function RentalRateCardsEditor({ configuration, edit, disabled, onDiscard }: Props) {
  const move = (index: number, offset: number) => edit((next) => {
    const target = index + offset;
    if (target < 0 || target >= next.tarifas.length) return;
    [next.tarifas[index], next.tarifas[target]] = [next.tarifas[target], next.tarifas[index]];
  });
  return <div className="rental-rate-cards">
    <div className="rental-config-toolbar">
      <div><h3>Tarifas centrales</h3>
        <p className="rental-config-muted">La tarifa más específica (tipo y tamaño) gana. La prioridad y el orden resuelven empates.</p></div>
      {!disabled && <div className="rental-config-actions">
        {onDiscard && <button type="button" className="rental-config-button" onClick={onDiscard}>Descartar edición</button>}
        <button type="button" className="rental-config-button" disabled={configuration.tarifas.length >= 60}
          onClick={() => edit((next) => { next.tarifas.push(newRateCard()); })}>
          <Plus aria-hidden="true" />Nueva tarifa central
        </button>
      </div>}
    </div>
    {configuration.tarifas.length === 0 && <div className="rental-config-state">
      <p>Aún no hay tarifas centrales.</p>
      <p className="rental-config-muted">Crea una tarifa para un tipo y tamaño de vehículo, o usa “Cualquier tipo / tamaño” como respaldo.</p>
    </div>}
    <fieldset disabled={disabled} className="rental-config-fields">
      {configuration.tarifas.map((card, index) => {
        const prefix = `la tarifa ${index + 1}`;
        return <article key={card.id} className="rental-rate-card" data-active={card.activa}>
          <header className="rental-rate-card-header">
            <div className="rental-rate-card-title">
              <input aria-label={`Nombre de ${prefix}`} maxLength={120} value={card.nombre}
                placeholder="Ej. SUV tamaño L"
                onChange={(event) => edit((next) => { next.tarifas[index].nombre = event.target.value; })} />
              <p>{rentalRateGroupLabel(card)} · {card.activa ? 'Activa' : 'Inactiva'}</p>
            </div>
            {!disabled && <div className="rental-config-actions">
              <button type="button" className="rental-config-icon" aria-label={`Subir ${card.nombre || prefix}`}
                disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp aria-hidden="true" /></button>
              <button type="button" className="rental-config-icon" aria-label={`Bajar ${card.nombre || prefix}`}
                disabled={index === configuration.tarifas.length - 1} onClick={() => move(index, 1)}><ArrowDown aria-hidden="true" /></button>
              <button type="button" className="rental-config-icon" aria-label={`Duplicar ${card.nombre || prefix}`}
                disabled={configuration.tarifas.length >= 60}
                onClick={() => edit((next) => { next.tarifas.splice(index + 1, 0, copyRateCard(card)); })}>
                <Copy aria-hidden="true" /></button>
              <button type="button" className="rental-config-icon" aria-label={`Eliminar ${card.nombre || prefix}`}
                onClick={() => edit((next) => { next.tarifas.splice(index, 1); })}><Trash2 aria-hidden="true" /></button>
            </div>}
          </header>
          <div className="rental-rate-card-grid">
            <label className="rental-config-field">Descripción
              <input aria-label={`Descripción de ${prefix}`} maxLength={300} value={card.descripcion}
                placeholder="Uso interno o vigencia"
                onChange={(event) => edit((next) => { next.tarifas[index].descripcion = event.target.value; })} />
            </label>
            <label className="rental-config-field">Tipo de vehículo
              <input aria-label={`Tipo de vehículo de ${prefix}`} maxLength={80} value={card.tipoVehiculo}
                placeholder="Cualquier tipo"
                onChange={(event) => edit((next) => { next.tarifas[index].tipoVehiculo = event.target.value; })} />
            </label>
            <label className="rental-config-field">Tamaño
              <select aria-label={`Tamaño de ${prefix}`} value={card.tamano ?? ''}
                onChange={(event) => edit((next) => {
                  next.tarifas[index].tamano = event.target.value === ''
                    ? null : event.target.value as RentalRateCard['tamano'];
                })}>
                <option value="">Cualquier tamaño</option>
                {RENTAL_VEHICLE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
            <label className="rental-config-field">Precio por 24 horas
              <CurrencyInput aria-label={`Precio por 24 horas de ${prefix}`} value={card.precioDiario ? String(card.precioDiario) : ''}
                placeholder="0"
                onChange={(value) => edit((next) => { next.tarifas[index].precioDiario = Number(value.slice(0, 9)); })} />
            </label>
            <label className="rental-config-field">Prioridad
              <input type="number" min={0} max={999} step={1} aria-label={`Prioridad de ${prefix}`} value={card.prioridad}
                onChange={(event) => edit((next) => {
                  next.tarifas[index].prioridad = Math.min(999, Math.max(0, Math.trunc(Number(event.target.value) || 0)));
                })} />
            </label>
            <label className="rental-config-check rental-rate-card-active">
              <input type="checkbox" aria-label={`Activar ${prefix}`} checked={card.activa}
                onChange={(event) => edit((next) => { next.tarifas[index].activa = event.target.checked; })} />
              Disponible para asignación automática
            </label>
          </div>
          <details className="rental-rate-card-concepts">
            <summary>Conceptos y precios <span>{Object.keys(card.conceptos).length} con precio propio · {card.incluidos.length} incluidos</span></summary>
            {card.descripcion && <p className="rental-config-muted">{card.descripcion}</p>}
            <div className="rental-rate-card-concept-list">
              {configuration.conceptos.map((concept) => {
                const included = card.incluidos.includes(concept.id);
                const custom = Object.hasOwn(card.conceptos, concept.id);
                return <div key={concept.id} className="rental-rate-card-concept" data-included={included}>
                  <div>
                    <strong>{concept.nombre}</strong>
                    <small>{concept.cobro === 'diario' ? 'Cobro diario' : 'Cobro único'} · {concept.activo ? 'Activo' : 'Inactivo'}</small>
                  </div>
                  <label className="rental-config-field">Precio
                    <CurrencyInput aria-label={`Precio de ${concept.nombre} en ${prefix}`} value={custom ? String(card.conceptos[concept.id]) : ''}
                      placeholder={concept.precio ? `Catálogo: ${concept.precio}` : 'Catálogo: 0'} disabled={included}
                      onChange={(value) => edit((next) => {
                        if (value === '') delete next.tarifas[index].conceptos[concept.id];
                        else next.tarifas[index].conceptos[concept.id] = Number(value.slice(0, 9));
                      })} />
                  </label>
                  <label className="rental-config-check">
                    <input type="checkbox" aria-label={`Incluir ${concept.nombre} en ${prefix}`} checked={included}
                      onChange={(event) => edit((next) => {
                        const target = next.tarifas[index];
                        target.incluidos = event.target.checked
                          ? [...new Set([...target.incluidos, concept.id])]
                          : target.incluidos.filter((id) => id !== concept.id);
                        if (event.target.checked) delete target.conceptos[concept.id];
                      })} />
                    Incluido
                  </label>
                </div>;
              })}
            </div>
          </details>
        </article>;
      })}
    </fieldset>
  </div>;
}
