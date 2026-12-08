import { ArrowDown, ArrowUp, Plus, RotateCcw } from 'lucide-react';

import type { RentalConfiguration, RentalVehicleCategory } from '@unithor/shared';

interface Props {
  configuration: RentalConfiguration;
  edit: (update: (configuration: RentalConfiguration) => void) => void;
  disabled: boolean;
  onDiscard?: () => void;
}

export default function RentalCategoriesEditor({ configuration, edit, disabled, onDiscard }: Props) {
  const categories = configuration.categorias;
  const change = (id: string, values: Partial<Pick<RentalVehicleCategory, 'nombre' | 'activo'>>) => edit((next) => {
    const category = next.categorias.find((entry) => entry.id === id);
    if (category) Object.assign(category, values);
  });
  const move = (id: string, offset: number) => edit((next) => {
    const index = next.categorias.findIndex((entry) => entry.id === id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= next.categorias.length) return;
    [next.categorias[index], next.categorias[target]] = [next.categorias[target], next.categorias[index]];
  });
  const add = () => {
    const category: RentalVehicleCategory = { id: crypto.randomUUID(), nombre: '', activo: true };
    edit((next) => { if (next.categorias.length < 200) next.categorias.push(category); });
  };

  return <div className="rental-categories">
    <div className="rental-config-toolbar">
      <h3>Categorías de vehículos</h3>
      {!disabled && <div className="rental-config-actions">
        <button type="button" className="rental-config-icon" aria-label="Descartar edición" title="Descartar edición"
          disabled={!onDiscard} onClick={onDiscard}><RotateCcw aria-hidden="true" /></button>
        <button type="button" className="rental-config-button"
          disabled={categories.length >= 200} onClick={add}><Plus aria-hidden="true" />Nueva categoría</button>
      </div>}
    </div>
    <fieldset disabled={disabled} className="rental-config-fields">
      <div className="rental-config-table-wrap"><table className="rental-config-table rental-categories-table" aria-label="Categorías de vehículos">
        <thead><tr><th scope="col">Nombre</th><th scope="col">Activo</th><th scope="col">Orden</th></tr></thead>
        <tbody>
          {categories.map((category, index) => {
            const name = category.nombre || `categoría ${index + 1}`;
            return <tr key={category.id} data-active={category.activo}>
              <td><input aria-label={`Nombre de la categoría ${index + 1}`} maxLength={100} value={category.nombre}
                placeholder="Nombre de categoría" onChange={(event) => change(category.id, { nombre: event.target.value })} /></td>
              <td><input type="checkbox" aria-label={`Activar ${name}`} checked={category.activo}
                onChange={(event) => change(category.id, { activo: event.target.checked })} /></td>
              <td><div className="rental-config-actions">
                <button type="button" className="rental-config-icon" aria-label={`Subir ${name}`} title={`Subir ${name}`}
                  disabled={index === 0} onClick={() => move(category.id, -1)}><ArrowUp aria-hidden="true" /></button>
                <button type="button" className="rental-config-icon" aria-label={`Bajar ${name}`} title={`Bajar ${name}`}
                  disabled={index === categories.length - 1} onClick={() => move(category.id, 1)}><ArrowDown aria-hidden="true" /></button>
              </div></td>
            </tr>;
          })}
          {categories.length === 0 && <tr><td colSpan={3} className="rental-config-state">Aún no hay categorías.</td></tr>}
        </tbody>
      </table></div>
    </fieldset>
  </div>;
}
