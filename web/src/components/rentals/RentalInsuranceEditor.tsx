import { ArrowDown, ArrowUp, Plus, RotateCcw } from 'lucide-react';

import CurrencyInput from '../common/CurrencyInput';

import type { RentalConfiguration, RentalInsuranceType } from '@unithor/shared';

interface Props {
  configuration: RentalConfiguration;
  edit: (update: (configuration: RentalConfiguration) => void) => void;
  disabled: boolean;
  onDiscard?: () => void;
  showToolbar?: boolean;
}

export default function RentalInsuranceEditor({ configuration, edit, disabled, onDiscard, showToolbar = true }: Props) {
  const insurances = configuration.seguros ?? [];
  const change = (id: string, update: (insurance: RentalInsuranceType) => void) => edit((next) => {
    const insurance = next.seguros.find((entry) => entry.id === id);
    if (insurance) update(insurance);
  });
  const move = (id: string, offset: number) => edit((next) => {
    const index = next.seguros.findIndex((entry) => entry.id === id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= next.seguros.length) return;
    [next.seguros[index], next.seguros[target]] = [next.seguros[target], next.seguros[index]];
  });

  return <div className="rental-insurances">
    {showToolbar && <div className="rental-config-toolbar">
      <h3>Seguros</h3>
      {!disabled && <div className="rental-config-actions">
        {onDiscard && <button type="button" className="rental-config-icon" aria-label="Descartar edición" title="Descartar edición" onClick={onDiscard}><RotateCcw aria-hidden="true" /></button>}
        <button type="button" className="rental-config-button" disabled={insurances.length >= 100} onClick={() => {
          const insurance: RentalInsuranceType = { id: `seguro-${crypto.randomUUID()}`, nombre: '', descripcion: '', precio: 0, cobro: 'unico', activo: true };
          edit((next) => { (next.seguros ??= []).push(insurance); });
        }}><Plus aria-hidden="true" />Nuevo seguro</button>
      </div>}
    </div>}
    {insurances.length === 0 && <p className="rental-config-state">Aún no hay seguros.</p>}
    <fieldset disabled={disabled} className="rental-config-fields rental-insurance-list">
      {insurances.map((insurance, index) => {
        const prefix = `el seguro ${index + 1}`;
        const name = insurance.nombre || `seguro ${index + 1}`;
        const groups = insurance.categorias ?? [];
        const allCategories = groups.length === 0;
        return <article key={insurance.id} className="rental-rate-card rental-insurance-card" data-active={insurance.activo}>
          <header className="rental-rate-card-header">
            <div className="rental-rate-card-title">
              <input autoFocus={!insurance.nombre} aria-label={`Nombre del seguro ${index + 1}`} maxLength={100} value={insurance.nombre} placeholder="Nombre de seguro"
                onChange={(event) => { const value = event.target.value; change(insurance.id, (target) => { target.nombre = value; }); }} />
              <p>{insurance.activo ? 'Activo' : 'Inactivo'}</p>
            </div>
            {!disabled && <div className="rental-config-actions">
              <button type="button" className="rental-config-button" aria-label={`Subir ${name}`} disabled={index === 0}
                onClick={() => move(insurance.id, -1)}><ArrowUp aria-hidden="true" />Subir</button>
              <button type="button" className="rental-config-button" aria-label={`Bajar ${name}`} disabled={index === insurances.length - 1}
                onClick={() => move(insurance.id, 1)}><ArrowDown aria-hidden="true" />Bajar</button>
            </div>}
          </header>
          <div className="rental-rate-card-grid">
            <label className="rental-config-field rental-insurance-description">Descripción
              <input aria-label={`Descripción del seguro ${index + 1}`} maxLength={500} value={insurance.descripcion}
                onChange={(event) => { const value = event.target.value; change(insurance.id, (target) => { target.descripcion = value; }); }} />
            </label>
            <label className="rental-config-field">Precio
              <CurrencyInput aria-label={`Precio del seguro ${index + 1}`} value={String(insurance.precio)} placeholder="0"
                onChange={(value) => change(insurance.id, (target) => { target.precio = Number(value.slice(0, 9)); })} />
            </label>
            <label className="rental-config-field">Cobro
              <select aria-label={`Cobro del seguro ${index + 1}`} value={insurance.cobro}
                onChange={(event) => { const value = event.target.value as RentalInsuranceType['cobro']; change(insurance.id, (target) => { target.cobro = value; }); }}>
                <option value="unico">Único</option><option value="diario">Diario</option>
              </select>
            </label>
            <label className="rental-config-field">Deducible (opcional)
              <input aria-label={`Deducible del seguro ${index + 1}`} maxLength={200} value={insurance.deducible ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  change(insurance.id, (target) => { if (value) target.deducible = value; else delete target.deducible; });
                }} />
            </label>
            <label className="rental-config-check rental-rate-card-active">
              <input type="checkbox" aria-label={`Activar ${name}`} checked={insurance.activo}
                onChange={(event) => { const value = event.target.checked; change(insurance.id, (target) => { target.activo = value; }); }} />Activo
            </label>
          </div>
          <details className="rental-rate-card-concepts rental-insurance-categories">
            <summary>Categorías y precios <span>{allCategories ? 'Todas las categorías' : `${groups.length} categorías`}</span></summary>
            <label className="rental-config-field rental-insurance-applicability">Aplicación
              <select aria-label={`Aplicación del seguro ${index + 1}`} value={allCategories ? 'all' : 'selected'}
                onChange={(event) => {
                  const all = event.target.value === 'all';
                  change(insurance.id, (target) => {
                    if (all) delete target.categorias;
                    else {
                      target.categorias = configuration.categorias.filter((category) => category.activo).map((category) => category.id);
                      for (const id of Object.keys(target.preciosPorCategoria ?? {})) {
                        if (!target.categorias.includes(id)) delete target.preciosPorCategoria![id];
                      }
                    }
                  });
                }}>
                <option value="all">Todas las categorías</option>
                <option value="selected" disabled={allCategories && !configuration.categorias.some((category) => category.activo)}>Categorías específicas</option>
              </select>
            </label>
            {configuration.categorias.length === 0 ? <p className="rental-config-muted">Aún no hay categorías.</p> :
              <div className="rental-config-table-wrap"><table className="rental-config-table rental-insurance-categories-table" aria-label={`Categorías del seguro ${index + 1}`}>
                <thead><tr><th scope="col">Categoría</th><th scope="col">Aplica</th><th scope="col">Precio propio (opcional)</th></tr></thead>
                <tbody>{configuration.categorias.map((category) => {
                  const applies = allCategories || groups.includes(category.id);
                  const custom = Object.hasOwn(insurance.preciosPorCategoria ?? {}, category.id);
                  return <tr key={category.id}>
                    <td data-label="Categoría">{category.nombre}{category.activo ? '' : ' (inactiva)'}</td>
                    <td data-label="Aplica"><input type="checkbox" aria-label={`Aplicar ${category.nombre} en ${prefix}`} checked={applies}
                      disabled={allCategories || (!category.activo && !applies) || (applies && groups.length === 1)}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        change(insurance.id, (target) => {
                          target.categorias = checked ? [...new Set([...(target.categorias ?? []), category.id])]
                            : target.categorias?.filter((id) => id !== category.id);
                          if (!checked && target.preciosPorCategoria) delete target.preciosPorCategoria[category.id];
                        });
                      }} /></td>
                    <td data-label="Precio propio (opcional)"><CurrencyInput aria-label={`Precio de ${category.nombre} en ${prefix}`} disabled={!applies}
                      value={custom ? String(insurance.preciosPorCategoria![category.id]) : ''} placeholder={`General: ${insurance.precio.toLocaleString('es-CL')}`}
                      onChange={(value) => change(insurance.id, (target) => {
                        if (value === '') {
                          if (target.preciosPorCategoria) delete target.preciosPorCategoria[category.id];
                        } else (target.preciosPorCategoria ??= {})[category.id] = Number(value.slice(0, 9));
                      })} /></td>
                  </tr>;
                })}</tbody>
              </table></div>}
          </details>
        </article>;
      })}
    </fieldset>
  </div>;
}
