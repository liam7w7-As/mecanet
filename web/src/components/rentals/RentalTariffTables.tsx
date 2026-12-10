import {
  rentalInsuranceApplies, RENTAL_FEES,
} from '@unithor/shared';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';

import { formatClp } from '../../lib/formatters';
import CurrencyInput from '../common/CurrencyInput';

import type {
  RentalConcept, RentalConfiguration, RentalInsuranceType, RentalRateCard, RentalVehicleCategory,
} from '@unithor/shared';

type RentalLocation = RentalConfiguration['lugares'][number];

export interface RentalTariffTableProps {
  configuration: RentalConfiguration;
  edit: (update: (configuration: RentalConfiguration) => void) => void;
  disabled: boolean;
}

const normalize = (value: string): string =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('es');
const numberOrNull = (value: string): number | null => value === '' ? null : Number(value.slice(0, 9));
const ufOrNull = (value: string): number | null => value === '' ? null : Math.round(Number(value) * 100) / 100;
const numberValue = (value: number | null | undefined): string => value === null || value === undefined ? '' : String(value);
const isLegacyFee = (id: string): boolean => RENTAL_FEES.some((fee) => fee === id);

const move = (
  edit: RentalTariffTableProps['edit'],
  id: string,
  offset: number,
) => edit((next) => {
  const rows = next.lugares;
  const index = rows.findIndex((entry) => entry.id === id);
  const target = index + offset;
  if (index < 0 || target < 0 || target >= rows.length) return;
  [rows[index], rows[target]] = [rows[target], rows[index]];
});

const uniqueCardName = (cards: readonly RentalRateCard[], base: string): string => {
  const used = new Set(cards.map((card) => normalize(card.nombre)));
  if (!used.has(normalize(base))) return base;
  let suffix = 2;
  while (used.has(normalize(`${base} ${suffix}`))) suffix += 1;
  return `${base} ${suffix}`;
};

const emptyRateCard = (cards: readonly RentalRateCard[], nombre: string, categoriaRentacar: string | null): RentalRateCard => ({
  id: `tarifa-${crypto.randomUUID()}`, nombre: uniqueCardName(cards, nombre), descripcion: '', activa: true,
  prioridad: 100, tipoVehiculo: '', tamano: null, categoriaRentacar, modoPrecio: 'fijo', precioDiario: 0,
  precioSemanal: null, precioMensualUF: null, tramos: [], seguroIncluidoId: null, seguroObligatorio: false,
  conceptos: {}, incluidos: [],
});

const nextInsuranceName = (insurances: readonly RentalInsuranceType[]): string => {
  const used = new Set(insurances.map((insurance) => normalize(insurance.nombre)));
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const name = `Seguro ${letter}`;
    if (!used.has(normalize(name))) return name;
  }
  return `Seguro ${insurances.length + 1}`;
};

const addInsurance = ({ configuration, edit }: Pick<RentalTariffTableProps, 'configuration' | 'edit'>) => {
  const insurance: RentalInsuranceType = {
    id: `seguro-${crypto.randomUUID()}`, nombre: nextInsuranceName(configuration.seguros),
    descripcion: '', activo: true, precio: 0, cobro: 'unico',
  };
  edit((next) => { if (next.seguros.length < 100) next.seguros.push(insurance); });
};

const addLocation = ({ edit }: Pick<RentalTariffTableProps, 'edit'>) => {
  const place: RentalLocation = {
    id: `lugar-${crypto.randomUUID()}`, nombre: '', entrega: 0, devolucion: 0,
    entregaFueraHorario: null, devolucionFueraHorario: null, entregaFeriado: null, devolucionFeriado: null, activo: true,
  };
  edit((next) => { if (next.lugares.length < 100) next.lugares.push(place); });
};

const addExtra = ({ edit }: Pick<RentalTariffTableProps, 'edit'>) => {
  const concept: RentalConcept = {
    id: `concepto-${crypto.randomUUID()}`, nombre: '', categoria: 'extra', cobro: 'diario',
    precio: 0, precioSemanal: null, precioMensualUF: null, activo: true,
  };
  edit((next) => { if (next.conceptos.length < 60) next.conceptos.push(concept); });
};

function VehicleCategoryRow({ category, card, edit, disabled }: {
  category: RentalVehicleCategory;
  card?: RentalRateCard;
  edit: RentalTariffTableProps['edit'];
  disabled: boolean;
}) {
  const factorMode = card?.modoPrecio === 'factor';
  const change = (values: Partial<RentalRateCard>) => edit((next) => {
    let target = next.tarifas.find((entry) => entry.categoriaRentacar === category.id);
    if (!target) {
      target = emptyRateCard(next.tarifas, category.nombre, category.id);
      next.tarifas.push(target);
    }
    Object.assign(target, values);
  });
  return <tr data-active={card?.activa ?? true} data-configured={Boolean(card)}>
    <th scope="row" className="rental-tariff-name-cell rental-tariff-category-cell">
      <span className="rental-tariff-category-name">{category.nombre}</span>
      {!category.activo && <small>Inactiva</small>}
    </th>
    <td>{factorMode
      ? <output className="rental-tariff-output" aria-label={`Precio diario de ${category.nombre}`}>
        {formatClp(Math.round((card?.precioBase ?? 0) * (card?.factor ?? 1)))}
      </output>
      : <CurrencyInput aria-label={`Precio diario de ${category.nombre}`}
        value={numberValue(card?.precioDiario)} placeholder="0" disabled={disabled}
        onChange={(value) => change({ precioDiario: Number(value.slice(0, 9)) })} />}</td>
    <td><CurrencyInput aria-label={`Precio semanal de ${category.nombre}`}
      value={numberValue(card?.precioSemanal)} placeholder="Opcional" disabled={disabled}
      onChange={(value) => change({ precioSemanal: numberOrNull(value) })} /></td>
    <td><CurrencyInput aria-label={`Precio mensual de ${category.nombre}`} allowDecimals
      value={numberValue(card?.precioMensualUF)} placeholder="UF" disabled={disabled}
      onChange={(value) => change({ precioMensualUF: ufOrNull(value) })} /></td>
    <td><input type="checkbox" aria-label={`Activar tarifa ${category.nombre}`} checked={card?.activa ?? true}
      disabled={disabled || !card} onChange={(event) => change({ activa: event.target.checked })} /></td>
    <td>
      <div className="rental-config-actions rental-tariff-row-actions">
        {card && <button type="button" className="rental-config-icon" aria-label={`Eliminar tarifa ${category.nombre}`}
          title={`Eliminar tarifa ${category.nombre}`} disabled={disabled}
          onClick={() => edit((next) => {
            const position = next.tarifas.findIndex((entry) => entry.id === card.id);
            if (position >= 0) next.tarifas.splice(position, 1);
          })}><Trash2 aria-hidden="true" /></button>}
      </div>
    </td>
  </tr>;
}

export function RentalVehicleRatesTable({ configuration, edit, disabled }: RentalTariffTableProps) {
  const cards = configuration.tarifas;
  const categories = configuration.categorias;
  const knownCategories = new Set(categories.map((category) => category.id));
  const categoryCards = new Map<string, RentalRateCard>();
  let outsideTable = 0;
  for (const card of cards) {
    if (card.categoriaRentacar && knownCategories.has(card.categoriaRentacar) && !categoryCards.has(card.categoriaRentacar)) {
      categoryCards.set(card.categoriaRentacar, card);
    } else outsideTable += 1;
  }
  const atCapacity = cards.length >= 60;

  return <div className="rental-tariff-table-block">
    <div className="rental-tariff-table-wrap">
      <table className="rental-tariff-table rental-vehicle-rates" aria-label="Tarifas de vehículos">
        <thead>
          <tr>
            <th scope="col">Categoría</th>
            <th scope="col" className="rental-tariff-money-col">Diario</th>
            <th scope="col" className="rental-tariff-money-col">Semanal</th>
            <th scope="col" className="rental-tariff-money-col">Mensual (UF)</th>
            <th scope="col">Activa</th>
            <th scope="col" className="rental-tariff-actions-col">Acciones</th>
          </tr>
        </thead>
        <tbody>
          {categories.map((category) => <VehicleCategoryRow key={category.id} category={category}
            card={categoryCards.get(category.id)} edit={edit}
            disabled={disabled || (!categoryCards.has(category.id) && atCapacity)} />)}
          {categories.length === 0 && <tr><td colSpan={6} className="rental-config-state">
            No hay categorías.
          </td></tr>}
        </tbody>
      </table>
    </div>
    {outsideTable > 0 && <p className="rental-tariff-table-note" role="note">
      {outsideTable} {outsideTable === 1 ? 'tarifa adicional' : 'tarifas adicionales'} en vista detallada.
    </p>}
  </div>;
}

export function RentalInsuranceRatesTable({ configuration, edit, disabled }: RentalTariffTableProps) {
  const insurances = configuration.seguros;
  const categories = configuration.categorias;
  const change = (id: string, update: (insurance: RentalInsuranceType) => void) => edit((next) => {
    const insurance = next.seguros.find((entry) => entry.id === id);
    if (insurance) update(insurance);
  });
  return <div className="rental-tariff-table-block">
    <div className="rental-tariff-table-wrap">
      <table className="rental-tariff-table rental-insurance-rates" aria-label="Tarifas de seguros">
        <thead>
          <tr>
            <th scope="col">Categoría</th>
            {insurances.map((insurance, index) => <th key={insurance.id} scope="col" className="rental-tariff-money-col">
              {insurance.nombre || `Seguro ${index + 1}`}
              {!insurance.activo && <small>Inactivo</small>}
            </th>)}
          </tr>
        </thead>
        <tbody>
          {categories.map((category) => (
            <tr key={category.id} data-active={category.activo}>
              <th scope="row" className="rental-tariff-name-cell rental-tariff-category-cell">
                <span className="rental-tariff-category-name">{category.nombre}</span>
                {!category.activo && <small>Inactiva</small>}
              </th>
              {insurances.map((insurance, index) => {
                const applies = rentalInsuranceApplies(insurance, category.id);
                const label = `Precio de ${category.nombre} en el seguro ${index + 1}`;
                return <td key={insurance.id}><CurrencyInput aria-label={label} disabled={disabled || !applies}
                  value={numberValue(insurance.preciosPorCategoria?.[category.id])}
                  placeholder={applies ? formatClp(insurance.precio) : 'No aplica'}
                  onChange={(value) => change(insurance.id, (target) => {
                    if (value === '') {
                      if (target.preciosPorCategoria) delete target.preciosPorCategoria[category.id];
                    } else (target.preciosPorCategoria ??= {})[category.id] = Number(value.slice(0, 9));
                  })} /></td>;
              })}
            </tr>
          ))}
          {(insurances.length === 0 || categories.length === 0) && <tr><td colSpan={insurances.length + 1} className="rental-config-state">
            {insurances.length === 0 ? 'No hay seguros.' : 'No hay categorías.'}
          </td></tr>}
        </tbody>
      </table>
    </div>
    {!disabled && <button type="button" className="rental-tariff-add-row" disabled={insurances.length >= 100}
      onClick={() => addInsurance({ configuration, edit })}><Plus aria-hidden="true" />Agregar seguro</button>}
  </div>;
}

const deliveryFields = [
  ['entrega', 'Entrega normal'],
  ['entregaFueraHorario', 'Entrega fuera de horario'],
  ['entregaFeriado', 'Entrega feriado'],
  ['devolucion', 'Devolución normal'],
  ['devolucionFueraHorario', 'Devolución fuera de horario'],
  ['devolucionFeriado', 'Devolución feriado'],
] as const;

export function RentalDeliveryRatesTable({ configuration, edit, disabled }: RentalTariffTableProps) {
  const places = configuration.lugares;
  const change = (id: string, values: Partial<RentalLocation>) => edit((next) => {
    const place = next.lugares.find((entry) => entry.id === id);
    if (place) Object.assign(place, values);
  });
  return <div className="rental-tariff-table-block">
    <div className="rental-tariff-table-wrap">
      <table className="rental-tariff-table rental-delivery-rates" aria-label="Tarifas de entrega y devolución">
        <colgroup span={1} /><colgroup span={3} /><colgroup span={3} /><colgroup span={2} />
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>Lugar</th>
            <th scope="colgroup" colSpan={3} className="rental-tariff-group-head rental-tariff-pickup">Entrega</th>
            <th scope="colgroup" colSpan={3} className="rental-tariff-group-head rental-tariff-return rental-tariff-group-start">Devolución</th>
            <th scope="col" rowSpan={2}>Activo</th>
            <th scope="col" rowSpan={2} className="rental-tariff-actions-col">Orden</th>
          </tr>
          <tr>
            <th scope="col" className="rental-tariff-pickup">Normal</th>
            <th scope="col" className="rental-tariff-pickup">Fuera de horario</th>
            <th scope="col" className="rental-tariff-pickup">Feriado</th>
            <th scope="col" className="rental-tariff-return rental-tariff-group-start">Normal</th>
            <th scope="col" className="rental-tariff-return">Fuera de horario</th>
            <th scope="col" className="rental-tariff-return">Feriado</th>
          </tr>
        </thead>
        <tbody>
          {places.map((place, index) => {
            const name = place.nombre || `el lugar ${index + 1}`;
            return <tr key={place.id} data-active={place.activo}>
              <td className="rental-tariff-name-cell">
                <input aria-label={`Nombre del lugar ${index + 1}`} maxLength={180} value={place.nombre}
                  placeholder="Oficina, aeropuerto u hotel" disabled={disabled}
                  onChange={(event) => change(place.id, { nombre: event.target.value })} />
              </td>
               {deliveryFields.map(([field, label]) => <td key={field} className={field === 'devolucion' ? 'rental-tariff-group-start' : undefined}>
                <CurrencyInput aria-label={`${label} en ${name}`} value={numberValue(place[field])}
                  placeholder="0" disabled={disabled}
                   onChange={(value) => change(place.id, {
                     [field]: field === 'entrega' || field === 'devolucion' ? Number(value.slice(0, 9)) : numberOrNull(value),
                   })} />
              </td>)}
              <td><input type="checkbox" aria-label={`Activar ${name}`} checked={place.activo} disabled={disabled}
                onChange={(event) => change(place.id, { activo: event.target.checked })} /></td>
              <td>
                <div className="rental-config-actions rental-tariff-row-actions">
                  <button type="button" className="rental-config-icon" aria-label={`Subir ${name}`} title={`Subir ${name}`}
                     disabled={disabled || index === 0} onClick={() => move(edit, place.id, -1)}>
                    <ArrowUp aria-hidden="true" /></button>
                  <button type="button" className="rental-config-icon" aria-label={`Bajar ${name}`} title={`Bajar ${name}`}
                     disabled={disabled || index === places.length - 1} onClick={() => move(edit, place.id, 1)}>
                    <ArrowDown aria-hidden="true" /></button>
                </div>
              </td>
            </tr>;
          })}
          {places.length === 0 && <tr><td colSpan={9} className="rental-config-state">
            No hay lugares.
          </td></tr>}
        </tbody>
      </table>
    </div>
    {!disabled && <button type="button" className="rental-tariff-add-row" disabled={places.length >= 100}
      onClick={() => addLocation({ edit })}><Plus aria-hidden="true" />Agregar lugar de entrega</button>}
  </div>;
}

export function RentalExtraRatesTable({ configuration, edit, disabled }: RentalTariffTableProps) {
  const hasInsuranceCatalog = Boolean(configuration.seguros.length);
  const extras = configuration.conceptos
    .filter((concept) => !isLegacyFee(concept.id) && (!hasInsuranceCatalog || concept.categoria !== 'seguro'));
  const change = (id: string, update: (concept: RentalConcept) => void) => edit((next) => {
    const concept = next.conceptos.find((entry) => entry.id === id);
    if (concept) update(concept);
  });
  return <div className="rental-tariff-table-block">
    <div className="rental-tariff-table-wrap">
      <table className="rental-tariff-table rental-extra-rates" aria-label="Tarifas de extras">
        <thead>
          <tr>
            <th scope="col">Extra</th>
            <th scope="col" className="rental-tariff-money-col">Diario</th>
            <th scope="col" className="rental-tariff-money-col">Semanal</th>
            <th scope="col" className="rental-tariff-money-col">Mensual (UF)</th>
            <th scope="col">Cobro</th>
            <th scope="col">Activo</th>
          </tr>
        </thead>
        <tbody>
          {extras.map((concept, extraIndex) => {
            const name = concept.nombre || `el extra ${extraIndex + 1}`;
            return <tr key={concept.id} data-active={concept.activo}>
              <td className="rental-tariff-name-cell">
                <input aria-label={`Nombre del extra ${extraIndex + 1}`} maxLength={100} value={concept.nombre}
                  placeholder="Ej. Silla infantil" disabled={disabled}
                  onChange={(event) => change(concept.id, (target) => { target.nombre = event.target.value; })} />
              </td>
              <td><CurrencyInput aria-label={`Precio diario del extra ${extraIndex + 1}`} value={String(concept.precio)}
                placeholder="0" disabled={disabled}
                onChange={(value) => change(concept.id, (target) => { target.precio = Number(value.slice(0, 9)); })} /></td>
              <td><CurrencyInput aria-label={`Precio semanal del extra ${extraIndex + 1}`}
                value={numberValue(concept.precioSemanal)} placeholder="Opcional" disabled={disabled}
                onChange={(value) => change(concept.id, (target) => { target.precioSemanal = numberOrNull(value); })} /></td>
               <td><CurrencyInput aria-label={`Precio mensual del extra ${extraIndex + 1}`} allowDecimals
                value={numberValue(concept.precioMensualUF)} placeholder="UF" disabled={disabled}
                 onChange={(value) => change(concept.id, (target) => { target.precioMensualUF = ufOrNull(value); })} /></td>
               <td><select aria-label={`Cobro del extra ${extraIndex + 1}`} value={concept.cobro} disabled={disabled}
                 onChange={(event) => change(concept.id, (target) => {
                   target.cobro = event.target.value as RentalConcept['cobro'];
                 })}>
                 <option value="diario">Diario</option><option value="unico">Único</option>
               </select></td>
              <td><input type="checkbox" aria-label={`Activar ${name}`} checked={concept.activo} disabled={disabled}
                onChange={(event) => change(concept.id, (target) => { target.activo = event.target.checked; })} /></td>
            </tr>;
          })}
          {extras.length === 0 && <tr><td colSpan={6} className="rental-config-state">
             No hay extras.
          </td></tr>}
        </tbody>
      </table>
    </div>
    {!disabled && <button type="button" className="rental-tariff-add-row" disabled={configuration.conceptos.length >= 60}
      onClick={() => addExtra({ edit })}><Plus aria-hidden="true" />Agregar extra</button>}
  </div>;
}
