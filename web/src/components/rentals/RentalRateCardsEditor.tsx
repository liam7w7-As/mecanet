import { rentalInsuranceApplies, rentalRateGroupLabel, RENTAL_VEHICLE_SIZES } from '@unithor/shared';
import { ArrowDown, ArrowUp, Copy, Plus, RotateCcw, Trash2 } from 'lucide-react';

import CurrencyInput from '../common/CurrencyInput';

import type { RentalConfiguration, RentalRateCard } from '@unithor/shared';

interface Props {
  configuration: RentalConfiguration;
  edit: (update: (configuration: RentalConfiguration) => void) => void;
  disabled: boolean;
  onDiscard?: () => void;
  showToolbar?: boolean;
}

const newRateCard = (): RentalRateCard => ({
  id: `tarifa-${crypto.randomUUID()}`,
  nombre: '',
  descripcion: '',
  activa: true,
  prioridad: 100,
  tipoVehiculo: '',
  tamano: null,
  categoriaRentacar: null,
  modoPrecio: 'fijo',
  precioDiario: 0,
  precioSemanal: null,
  precioMensualUF: null,
  tramos: [],
  seguroIncluidoId: null,
  seguroObligatorio: false,
  conceptos: {},
  incluidos: [],
});

const copyRateCard = (card: RentalRateCard): RentalRateCard => ({
  ...structuredClone(card),
  id: `tarifa-${crypto.randomUUID()}`,
  nombre: `${card.nombre} (copia)`,
});

export default function RentalRateCardsEditor({ configuration, edit, disabled, onDiscard, showToolbar = true }: Props) {
  const concepts = configuration.conceptos.filter((concept) => !configuration.seguros?.length || concept.categoria !== 'seguro');
  const change = (id: string, values: Partial<RentalRateCard>) => edit((next) => {
    const card = next.tarifas.find((entry) => entry.id === id);
    if (!card) return;
    Object.assign(card, values);
    if (values.modoPrecio === 'fijo') { delete card.precioBase; delete card.factor; }
    if (card.modoPrecio === 'factor') card.precioDiario = Math.round((card.precioBase ?? 0) * (card.factor ?? 1));
  });
  const move = (index: number, offset: number) => edit((next) => {
    const target = index + offset;
    if (target < 0 || target >= next.tarifas.length) return;
    [next.tarifas[index], next.tarifas[target]] = [next.tarifas[target], next.tarifas[index]];
  });
  return <div className="rental-rate-cards">
    {showToolbar && <div className="rental-config-toolbar">
      <h3>Tarifas</h3>
      {!disabled && <div className="rental-config-actions">
        {onDiscard && <button type="button" className="rental-config-button" onClick={onDiscard}><RotateCcw aria-hidden="true" />Descartar edición</button>}
        <button type="button" className="rental-config-button" disabled={configuration.tarifas.length >= 60}
          onClick={() => { const card = newRateCard(); edit((next) => { next.tarifas.push(card); }); }}>
          <Plus aria-hidden="true" />Nueva tarifa
        </button>
      </div>}
    </div>}
    {configuration.tarifas.length === 0 && <div className="rental-config-state">
      <p>Aún no hay tarifas.</p>
    </div>}
    <fieldset disabled={disabled} className="rental-config-fields">
      {configuration.tarifas.map((card, index) => {
        const prefix = `la tarifa ${index + 1}`;
        const legacy = !card.categoriaRentacar && Boolean(card.tipoVehiculo || card.tamano);
        const factorMode = card.modoPrecio === 'factor';
        const tiers = card.tramos ?? [];
        const insurances = configuration.seguros ?? [];
        return <article key={card.id} className="rental-rate-card" data-active={card.activa}>
          <header className="rental-rate-card-header">
            <div className="rental-rate-card-title">
              <input aria-label={`Nombre de ${prefix}`} maxLength={120} value={card.nombre}
                placeholder="Nombre de tarifa"
                onChange={(event) => edit((next) => { next.tarifas[index].nombre = event.target.value; })} />
              <p>{rentalRateGroupLabel(card, configuration.categorias)} · {card.activa ? 'Activa' : 'Inactiva'}</p>
            </div>
            {!disabled && <div className="rental-config-actions">
              <button type="button" className="rental-config-button" aria-label={`Subir ${card.nombre || prefix}`}
                disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp aria-hidden="true" />Subir</button>
              <button type="button" className="rental-config-button" aria-label={`Bajar ${card.nombre || prefix}`}
                disabled={index === configuration.tarifas.length - 1} onClick={() => move(index, 1)}><ArrowDown aria-hidden="true" />Bajar</button>
              <button type="button" className="rental-config-button" aria-label={`Duplicar ${card.nombre || prefix}`}
                disabled={configuration.tarifas.length >= 60}
                onClick={() => edit((next) => { next.tarifas.splice(index + 1, 0, copyRateCard(card)); })}>
                <Copy aria-hidden="true" />Duplicar</button>
              <button type="button" className="rental-config-button" aria-label={`Eliminar ${card.nombre || prefix}`}
                onClick={() => edit((next) => { next.tarifas.splice(index, 1); })}><Trash2 aria-hidden="true" />Eliminar</button>
            </div>}
          </header>
          <div className="rental-rate-card-grid">
            <label className="rental-config-field">Descripción
              <input aria-label={`Descripción de ${prefix}`} maxLength={300} value={card.descripcion}
                placeholder="Uso interno o vigencia"
                onChange={(event) => edit((next) => { next.tarifas[index].descripcion = event.target.value; })} />
            </label>
            <label className="rental-config-field">Categoría
              <select aria-label={`Categoría de ${prefix}`} value={card.categoriaRentacar ?? ''}
                onChange={(event) => change(card.id, {
                  categoriaRentacar: event.target.value === '*' ? null : event.target.value || null,
                  tipoVehiculo: '', tamano: null,
                })}>
                <option value="">{legacy ? 'Sin categoría (tipo y tamaño)' : 'Todas las categorías'}</option>
                {legacy && <option value="*">Todas las categorías</option>}
                {configuration.categorias.map((category) => <option key={category.id} value={category.id} disabled={!category.activo}>
                  {category.nombre}{category.activo ? '' : ' (inactiva)'}
                </option>)}
              </select>
            </label>
            {legacy && <><label className="rental-config-field">Tipo de vehículo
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
            </label></>}
            <label className="rental-config-field">Modo de precio
              <select aria-label={`Modo de precio de ${prefix}`} value={card.modoPrecio ?? 'fijo'}
                onChange={(event) => change(card.id, event.target.value === 'factor'
                  ? { modoPrecio: 'factor', precioBase: card.precioBase ?? card.precioDiario, factor: card.factor ?? 1 }
                  : { modoPrecio: 'fijo' })}>
                <option value="fijo">Fijo</option><option value="factor">Base × factor</option>
              </select>
            </label>
            {factorMode && <><label className="rental-config-field">Precio base
              <CurrencyInput aria-label={`Precio base de ${prefix}`} value={card.precioBase ? String(card.precioBase) : ''} placeholder="0"
                onChange={(value) => change(card.id, { precioBase: Number(value.slice(0, 9)) })} />
            </label>
            <label className="rental-config-field">Factor
              <input type="number" min={0} max={100} step="any" aria-label={`Factor de ${prefix}`} value={card.factor ?? 1}
                onChange={(event) => change(card.id, { factor: Number(event.target.value) })} />
            </label></>}
            <label className="rental-config-field">Precio por 24 horas
              {factorMode ? <output className="rental-config-price" aria-label={`Precio por 24 horas de ${prefix}`}>
                {Math.round((card.precioBase ?? 0) * (card.factor ?? 1)).toLocaleString('es-CL')}
              </output> :
              <CurrencyInput aria-label={`Precio por 24 horas de ${prefix}`} value={card.precioDiario ? String(card.precioDiario) : ''}
                placeholder="0"
                onChange={(value) => change(card.id, { precioDiario: Number(value.slice(0, 9)) })} />}
            </label>
            <label className="rental-config-field">Precio semanal
              <CurrencyInput aria-label={`Precio semanal de ${prefix}`} value={card.precioSemanal ? String(card.precioSemanal) : ''}
                placeholder="Opcional"
                onChange={(value) => change(card.id, { precioSemanal: value === '' ? null : Number(value.slice(0, 9)) })} />
            </label>
            <label className="rental-config-field">Precio mensual (UF)
              <CurrencyInput allowDecimals aria-label={`Precio mensual en UF de ${prefix}`}
                value={card.precioMensualUF ? String(card.precioMensualUF) : ''} placeholder="Opcional"
                onChange={(value) => change(card.id, { precioMensualUF: value === '' ? null : Math.round(Number(value) * 100) / 100 })} />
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
              Activa
            </label>
            <label className="rental-config-field">Seguro incluido
              <select aria-label={`Seguro incluido de ${prefix}`} value={card.seguroIncluidoId ?? ''}
                onChange={(event) => change(card.id, { seguroIncluidoId: event.target.value || null })}>
                <option value="">Sin seguro incluido</option>
                {insurances.map((insurance) => {
                  const applies = rentalInsuranceApplies(insurance, card.categoriaRentacar);
                  return <option key={insurance.id} value={insurance.id} disabled={!insurance.activo || !applies}>
                    {insurance.nombre}{!insurance.activo ? ' (inactivo)' : !applies ? ' (otra categoría)' : ''}
                  </option>;
                })}
              </select>
            </label>
            <label className="rental-config-check rental-rate-card-active">
              <input type="checkbox" aria-label={`Seguro obligatorio de ${prefix}`} checked={card.seguroObligatorio ?? false}
                onChange={(event) => change(card.id, { seguroObligatorio: event.target.checked })} />Seguro obligatorio
            </label>
          </div>
          <details className="rental-rate-card-concepts rental-rate-tiers">
            <summary>Tramos por duración <span>{tiers.length} tramos</span></summary>
            <div className="rental-config-table-wrap"><table className="rental-config-table rental-rate-tiers-table" aria-label={`Tramos de ${prefix}`}>
              <thead><tr><th scope="col">Desde día</th><th scope="col">Hasta día</th><th scope="col">Precio diario</th><th scope="col">Acción</th></tr></thead>
              <tbody>{tiers.map((tier, tierIndex) => {
                const label = `tramo ${tierIndex + 1} de ${prefix}`;
                const updateTier = (values: Partial<typeof tier>) => edit((next) => { Object.assign(next.tarifas[index].tramos![tierIndex], values); });
                return <tr key={tierIndex}>
                  <td><input type="number" min={1} max={3650} step={1} aria-label={`Desde día del ${label}`} value={tier.desdeDias}
                    onChange={(event) => updateTier({ desdeDias: Number(event.target.value) })} /></td>
                  <td><input type="number" min={1} max={3650} step={1} aria-label={`Hasta día del ${label}`} value={tier.hastaDias ?? ''} placeholder="Sin límite"
                    onChange={(event) => updateTier({ hastaDias: event.target.value === '' ? null : Number(event.target.value) })} /></td>
                  <td><CurrencyInput aria-label={`Precio diario del ${label}`} value={tier.precioDiario ? String(tier.precioDiario) : ''} placeholder="0"
                    onChange={(value) => updateTier({ precioDiario: Number(value.slice(0, 9)) })} /></td>
                  <td><button type="button" className="rental-config-button" aria-label={`Eliminar ${label}`}
                    onClick={() => edit((next) => { next.tarifas[index].tramos!.splice(tierIndex, 1); })}><Trash2 aria-hidden="true" />Eliminar</button></td>
                </tr>;
              })}</tbody>
            </table></div>
            {!disabled && <button type="button" className="rental-config-button" aria-label={`Añadir tramo a ${prefix}`} disabled={tiers.length >= 30}
              onClick={() => edit((next) => {
                const target = next.tarifas[index];
                const last = target.tramos?.at(-1);
                (target.tramos ??= []).push({ desdeDias: last ? (last.hastaDias ?? last.desdeDias) + 1 : 1, hastaDias: null, precioDiario: 0 });
              })}><Plus aria-hidden="true" />Añadir tramo</button>}
          </details>
          <details className="rental-rate-card-concepts">
            <summary>Conceptos y precios <span>{concepts.filter((concept) => Object.hasOwn(card.conceptos, concept.id)).length} con precio propio · {concepts.filter((concept) => card.incluidos.includes(concept.id)).length} incluidos</span></summary>
            {card.descripcion && <p className="rental-config-muted">{card.descripcion}</p>}
            <div className="rental-rate-card-concept-list">
              {concepts.map((concept) => {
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
