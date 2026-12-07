import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import VehicleDirectoryRow from '../VehicleDirectoryRow';

const props = {
  number: 1, plate: 'FLAB12', name: 'Toyota Hilux', owner: 'María Soto',
  ownerLabel: 'Responsable', facts: '18.400 km', onOpen: vi.fn(),
};

const statusControl = (
  <span className="fleet-status-control">
    <select aria-label="Estado operativo de FLAB-12" defaultValue="disponible">
      <option value="disponible">Disponible</option>
    </select>
  </span>
);

describe('VehicleDirectoryRow embedded status control', () => {
  it('does not toggle controlled expansion when the status select is clicked', () => {
    const onOpenChange = vi.fn();
    render(<VehicleDirectoryRow {...props} status={statusControl} open={false} onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole('combobox', { name: 'Estado operativo de FLAB-12' }));
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('keeps the summary as the only expansion trigger', () => {
    const onOpenChange = vi.fn();
    render(<VehicleDirectoryRow {...props} status={statusControl} open={false} onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByLabelText('Desplegar resumen de FLAB-12'));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(props.onOpen).not.toHaveBeenCalled();
  });
});
