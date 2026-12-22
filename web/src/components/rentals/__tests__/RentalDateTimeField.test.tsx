import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';

import { formatRentalDate } from '../../../hooks/useRentals';
import RentalDateTimeField from '../RentalDateTimeField';

function Field() {
  const [value, setValue] = useState('2026-07-01T00:07');
  return <>
    <RentalDateTimeField label="Retiro" value={value} onChange={setValue} required />
    <output>{value}</output>
  </>;
}

it('ofrece 00–23 y 00–59 en controles nativos de teclado sin reloj del dispositivo', () => {
  const { container } = render(<Field />);
  expect(container.querySelector('input[type="time"], input[type="datetime-local"]')).toBeNull();
  const date = screen.getByLabelText('Fecha de retiro');
  const hour = screen.getByRole('combobox', { name: 'Hora de retiro' });
  const minute = screen.getByRole('combobox', { name: 'Minutos de retiro' });
  for (const [control, length] of [[hour, 24], [minute, 60]] as const) {
    expect(within(control).getAllByRole('option').map((option) => option.textContent))
      .toEqual(Array.from({ length }, (_, index) => String(index).padStart(2, '0')));
    expect(control.tabIndex).toBe(0);
    expect(control).toHaveAccessibleDescription('Hora de Chile · 24 h');
  }
  expect(hour).toHaveValue('00');
  expect(minute).toHaveValue('07');
  hour.focus();
  fireEvent.change(hour, { target: { value: '23' } });
  expect(hour).toHaveFocus();
  expect(screen.getByRole('status')).toHaveTextContent('2026-07-01T23:07');
  fireEvent.change(minute, { target: { value: '59' } });
  fireEvent.change(date, { target: { value: '2026-07-02' } });
  expect(screen.getByRole('status')).toHaveTextContent('2026-07-02T23:59');
  fireEvent.change(date, { target: { value: '' } });
  expect(date).toBeInvalid();
  expect(hour).toBeDisabled();
  expect(minute).toBeDisabled();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

it.each([
  ['2026-07-01T03:59:00Z', '30-06-26, 23:59'],
  ['2026-07-01T04:00:00Z', '01-07-26, 00:00'],
  ['2026-12-01T03:00:00Z', '01-12-26, 00:00'],
  ['2026-12-01T15:05:00Z', '01-12-26, 12:05'],
  ['2026-12-01T17:08:00+01:00', '01-12-26, 13:08'],
])('muestra %s en el día y la hora de Santiago', (iso, expected) => {
  expect(formatRentalDate(iso)).toBe(expected);
});
