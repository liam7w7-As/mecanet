import { getRentalGuaranteeSchedules } from '@unithor/shared';
import { Plus, RotateCcw } from 'lucide-react';
import { useState } from 'react';

import CurrencyInput from '../common/CurrencyInput';

import type { RentalConfiguration, RentalGuaranteeSchedule } from '@unithor/shared';

interface Props {
  configuration: RentalConfiguration;
  edit: (update: (configuration: RentalConfiguration) => void) => void;
  disabled: boolean;
  onDiscard?: () => void;
}

export default function RentalGuaranteesEditor({ configuration, edit, disabled, onDiscard }: Props) {
  const [selectedId, setSelectedId] = useState('');
  const guarantees = getRentalGuaranteeSchedules(configuration);
  const selected = guarantees.find(({ id }) => id === selectedId) ?? guarantees[0];
  const change = (id: string, update: (guarantee: RentalGuaranteeSchedule) => void) => edit((next) => {
    const guarantees = next.garantias ??= structuredClone(getRentalGuaranteeSchedules(next));
    const guarantee = guarantees.find((entry) => entry.id === id);
    if (guarantee) update(guarantee);
  });

  return <div className="rental-guarantees">
    <div className="rental-config-toolbar">
      <h3>Garantías</h3>
      {!disabled && <div className="rental-config-actions">
        {onDiscard && <button type="button" className="rental-config-icon" aria-label="Descartar edición" title="Descartar edición" onClick={onDiscard}><RotateCcw aria-hidden="true" /></button>}
        <button type="button" className="rental-config-button" disabled={guarantees.length >= 60} onClick={() => {
          const guarantee: RentalGuaranteeSchedule = {
            id: `garantia-${crypto.randomUUID()}`, nombre: '', seguroId: null, activo: true, montosPorCategoria: {},
          };
          edit((next) => { (next.garantias ??= structuredClone(getRentalGuaranteeSchedules(next))).push(guarantee); });
          setSelectedId(guarantee.id);
        }}><Plus aria-hidden="true" />Nueva garantía</button>
      </div>}
    </div>
    {!selected ? <p className="rental-config-state">Aún no hay garantías.</p> : <>
      <label className="rental-config-field rental-guarantee-selector">Tipo de garantía
        <select aria-label="Tipo de garantía" value={selected.id} onChange={(event) => setSelectedId(event.target.value)}>
          {guarantees.map((guarantee) => <option key={guarantee.id} value={guarantee.id}>
            {guarantee.nombre || 'Nueva garantía'}{guarantee.activo ? '' : ' (inactiva)'}
          </option>)}
        </select>
      </label>
      <fieldset key={selected.id} disabled={disabled} className="rental-config-fields rental-guarantee-details">
        <div className="rental-rate-card-grid">
          <label className="rental-config-field">Nombre
            <input autoFocus={!selected.nombre} aria-label="Nombre de la garantía" maxLength={100} value={selected.nombre} placeholder="Nombre de garantía"
              onChange={(event) => { const value = event.target.value; change(selected.id, (target) => { target.nombre = value; }); }} />
          </label>
          <label className="rental-config-field">Seguro vinculado
            <select aria-label="Seguro vinculado a la garantía" value={selected.seguroId ?? ''}
              onChange={(event) => { const value = event.target.value; change(selected.id, (target) => { target.seguroId = value || null; }); }}>
              <option value="">Cualquier seguro</option>
              {configuration.seguros.map((insurance) => <option key={insurance.id} value={insurance.id}>
                {insurance.nombre}{insurance.activo ? '' : ' (inactivo)'}
              </option>)}
            </select>
          </label>
          <label className="rental-config-check rental-rate-card-active">
            <input type="checkbox" aria-label="Activar garantía" checked={selected.activo}
              onChange={(event) => { const checked = event.target.checked; change(selected.id, (target) => { target.activo = checked; }); }} />Activa
          </label>
        </div>
        {configuration.categorias.length === 0 ? <p className="rental-config-state">Aún no hay categorías.</p> :
          <div className="rental-config-table-wrap"><table className="rental-config-table rental-guarantees-table" aria-label="Montos de garantía por categoría">
            <thead><tr><th scope="col">Categoría</th><th scope="col">Monto de garantía (CLP)</th></tr></thead>
            <tbody>{configuration.categorias.map((category) => <tr key={category.id} data-active={category.activo}>
              <td data-label="Categoría">{category.nombre}{!category.activo && <span className="rental-config-badge">Inactiva</span>}</td>
              <td data-label="Monto de garantía (CLP)"><CurrencyInput aria-label={`Garantía de ${category.nombre}`} placeholder="Sin configurar"
                value={selected.montosPorCategoria[category.id] === undefined ? '' : String(selected.montosPorCategoria[category.id])}
                onChange={(value) => change(selected.id, (target) => {
                  if (value === '') delete target.montosPorCategoria[category.id];
                  else target.montosPorCategoria[category.id] = Number(value.slice(0, 9));
                })} /></td>
            </tr>)}</tbody>
          </table></div>}
      </fieldset>
    </>}
  </div>;
}
