import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { calculateDpWorkQuote, createDefaultDpConfiguration, dpQuoteInputSchema } from '@unithor/shared';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../../lib/api';
import { quotationRecoverySchema } from '../../../lib/form-recovery.schemas';
import WorkOrderItemsEditor, { createEmptyWorkOrderItem } from '../WorkOrderItemsEditor';

import type { EditableWorkOrderItem } from '../WorkOrderItemsEditor';
import type { DpQuoteInput } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));
vi.mock('../../../hooks/useCatalogEvents', () => ({ useCatalogEvents: vi.fn() }));

const configuration = createDefaultDpConfiguration();
configuration.tables.find((entry) => entry.id === 'polishing')!.basePrice = 10000;
configuration.tables.find((entry) => entry.id === 'global_polishing')!.basePrice = 150000;
configuration.tables.find((entry) => entry.id === 'global_painting_open')!.basePrice = 250000;
configuration.tables.find((entry) => entry.id === 'global_painting_closed')!.basePrice = 200000;
configuration.tables.find((entry) => entry.id === 'additional_alignment')!.basePrice = 10000;
configuration.tables.find((entry) => entry.id === 'additional_support_repair')!.basePrice = 10000;
const record = { revision: 2, configuration, updatedAt: '2026-11-24T12:00:00Z', lastEditor: null };
const selected = () => JSON.parse(screen.getByTestId('items').textContent ?? '[]') as EditableWorkOrderItem[];

function Harness({ body = 'suv', size = 'XL', initial = [] }: { body?: string; size?: string; initial?: EditableWorkOrderItem[] }) {
  const [items, setItems] = useState<EditableWorkOrderItem[]>(initial);
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return <QueryClientProvider client={client}>
    <WorkOrderItemsEditor serviceWorkspace presentation="reception" vehicle={{ id: 4, dpBodyTypeId: body, dpSizeId: size }}
      items={items} onChange={setItems} showDiscounts showExecution={false} />
    <output data-testid="items">{JSON.stringify(items)}</output>
  </QueryClientProvider>;
}

const dpItem = (patch: Partial<DpQuoteInput> = {}, itemPatch: Partial<EditableWorkOrderItem> = {}): EditableWorkOrderItem => {
  const selection: DpQuoteInput = { configurationRevision: 2, bodyTypeId: 'suv', sizeId: 'XL', scope: 'piece',
    pieceId: 'puerta', positionId: 'FL', operations: [{ operationId: 'painting_full' }], ...patch };
  const quote = calculateDpWorkQuote(configuration, selection, 2);
  return { ...createEmptyWorkOrderItem(), division: 'DP', subtipo: 'servicio_dp', descripcion: 'Servicio D&P guardado',
    precioUnitario: String(quote.precioUnitario), dpPricing: quote.selection, dpPricingSnapshot: quote, ...itemPatch };
};
const pieceOption = (piece: string, position: string) => within(screen.getByLabelText('Pieza y ubicación'))
  .queryAllByRole('option').find((option) => (option as HTMLOptionElement).value === JSON.stringify([piece, position]));

describe('Step 5 service workspace', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.get).mockImplementation(async (url) => ({ data: url === '/catalog/dp' ? record : { items: [], totalPages: 0 } }) as AxiosResponse);
    vi.mocked(api.post).mockImplementation(async (_url, input) => ({
      data: { quote: calculateDpWorkQuote(configuration, dpQuoteInputSchema.parse(input), 2) },
    }) as AxiosResponse);
  });

  it('uses the vehicle classification, supports multiple extras and edits without duplicating', async () => {
    render(<Harness />);
    const builder = await screen.findByRole('region', { name: 'Configurar servicio D&P' }, { timeout: 5000 });
    expect(await within(builder).findByText('SUV · XL')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Carrocería' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Pieza y ubicación'), { target: { value: JSON.stringify(['puerta', 'FL']) } });
    fireEvent.change(screen.getByLabelText('Reparación'), { target: { value: 'repair_dent' } });
    fireEvent.change(screen.getByLabelText('Nivel de daño'), { target: { value: 'D2' } });
    fireEvent.change(screen.getByLabelText('Pintura'), { target: { value: 'painting_full' } });
    fireEvent.click(screen.getByText('Servicios adicionales', { selector: 'summary' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Desmontaje y montaje' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pulido por pieza' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    await waitFor(() => expect(selected()).toHaveLength(1));
    expect(selected()[0].dpPricing).toMatchObject({ bodyTypeId: 'suv', sizeId: 'XL', damageLevelId: 'D2' });
    expect(selected()[0].dpPricing?.operations).toHaveLength(4);
    expect(selected()[0].division).toBe('DP');
    expect(pieceOption('puerta', 'FL')).toBeUndefined();
    expect(pieceOption('puerta', 'FR')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Editar servicio D&P 1' }));
    expect(pieceOption('puerta', 'FL')).toBeInTheDocument();
    expect(screen.getByLabelText('Pieza y ubicación')).toHaveValue(JSON.stringify(['puerta', 'FL']));
    expect(screen.getByLabelText('Nivel de daño')).toHaveValue('D2');
    fireEvent.change(screen.getByLabelText('Nivel de daño'), { target: { value: 'D3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(selected()[0].dpPricing?.damageLevelId).toBe('D3'));
    expect(selected()).toHaveLength(1);
    expect(pieceOption('puerta', 'FL')).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: /^ACC$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'D&P' }));
    expect(selected()).toHaveLength(1);
    // Recovery keeps the selection and quote, not just the description and price.
    const recovered = quotationRecoverySchema.shape.items.parse(selected());
    expect(recovered[0].dpPricing).toEqual(selected()[0].dpPricing);
    expect(recovered[0].dpPricingSnapshot).toEqual(selected()[0].dpPricingSnapshot);
    const original = selected()[0];
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar ítem 1' }));
    expect(pieceOption('puerta', 'FL')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(selected()).toEqual([original]);
    expect(pieceOption('puerta', 'FL')).toBeUndefined();
  });

  it('matches committed pieces by body, size and position, including snapshot-only selections', async () => {
    const current = dpItem({}, { dpPricing: undefined });
    const otherSize = dpItem({ sizeId: 'L', pieceId: 'capo', positionId: 'UNICA' });
    const otherBody = dpItem({ bodyTypeId: 'pickup', pieceId: 'parachoque', positionId: 'F' });
    const otherPosition = dpItem({ positionId: 'RR' });
    const initial = [current, otherSize, otherBody, otherPosition];
    render(<Harness initial={initial} />);
    await screen.findByLabelText('Pieza y ubicación', {}, { timeout: 5000 });
    expect(pieceOption('puerta', 'FL')).toBeUndefined();
    expect(pieceOption('puerta', 'RR')).toBeUndefined();
    expect(pieceOption('puerta', 'FR')).toBeInTheDocument();
    expect(pieceOption('capo', 'UNICA')).toBeInTheDocument();
    expect(pieceOption('parachoque', 'F')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Editar servicio D&P 1' }));
    expect(pieceOption('puerta', 'FL')).toBeInTheDocument();
    expect(pieceOption('puerta', 'RR')).toBeUndefined();
    expect(screen.getByLabelText('Pintura')).toHaveValue('painting_full');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar edición D&P' }));
    expect(pieceOption('puerta', 'FL')).toBeUndefined();
    expect(selected()).toEqual(initial);
  });

  it('hides only committed global operations for the same classification and edits them from the summary', async () => {
    const globalSelection: Partial<DpQuoteInput> = { scope: 'global', pieceId: undefined, positionId: undefined };
    const original = dpItem({ ...globalSelection, operations: [
      { operationId: 'global_polishing', descuentoTipo: 'porcentaje', descuentoValor: 10 },
      { operationId: 'additional_alignment' },
    ] }, { id: 91, descripcion: 'SUV XL · Vehículo completo — Pulido completo, Ajuste y alineación',
      cantidad: '2', descuentoTipo: 'fijo', descuentoValor: '1000',
      estadoOperativo: 'en_proceso', notasOperativas: 'Conservar nota', assignedUserId: 7 });
    const sameBody = dpItem({ ...globalSelection, operations: [{ operationId: 'global_painting_open' }] });
    const otherSize = dpItem({ ...globalSelection, sizeId: 'L', operations: [{ operationId: 'global_painting_closed' }] });
    const otherBody = dpItem({ ...globalSelection, bodyTypeId: 'pickup', operations: [{ operationId: 'additional_support_repair' }] });
    const initial = [original, sameBody, otherSize, otherBody];
    render(<Harness initial={initial} />);
    await screen.findByLabelText('Pieza y ubicación', {}, { timeout: 5000 });
    expect(pieceOption('puerta', 'FL')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Pieza y ubicación'), { target: { value: JSON.stringify(['puerta', 'FL']) } });
    fireEvent.click(screen.getByText('Servicios adicionales', { selector: 'summary' }));
    expect(screen.getByRole('checkbox', { name: 'Ajuste y alineación' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Completo' }));
    expect(screen.queryByRole('checkbox', { name: 'Pulido completo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Ajuste y alineación' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Pintura completa con puertas abiertas' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Pintura completa con puertas cerradas' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'Reparación de soportes' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: /^Trabajo extraordinario/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Editar servicio D&P 1' }));
    expect(screen.getByRole('checkbox', { name: 'Pulido completo' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Ajuste y alineación' })).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Pintura completa con puertas abiertas' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Editar servicio D&P' })).not.toBeInTheDocument());
    expect(selected()).toEqual(initial);
    expect(screen.queryByRole('checkbox', { name: 'Pulido completo' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar ítem 1' }));
    expect(screen.getByRole('checkbox', { name: 'Pulido completo' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Ajuste y alineación' })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Pintura completa con puertas abiertas' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(selected()).toEqual(initial);
    expect(screen.queryByRole('checkbox', { name: 'Pulido completo' })).not.toBeInTheDocument();
  });

  it('shows global services for Completo and sends no piece or damage', async () => {
    render(<Harness />);
    await screen.findByText('SUV · XL');
    fireEvent.click(screen.getByRole('button', { name: 'Completo' }));
    expect(screen.queryByLabelText('Pieza y ubicación')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Pulido completo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    await waitFor(() => expect(selected()).toHaveLength(1));
    expect(selected()[0].dpPricing?.scope).toBe('global');
    expect(selected()[0].dpPricing).not.toHaveProperty('pieceId');
    expect(selected()[0].dpPricing).not.toHaveProperty('damageLevelId');
  });

  it('never defaults a vehicle with a missing/invalid classification to another body', async () => {
    render(<Harness body="inexistente" size="" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Completa la carrocería');
    expect(screen.queryByLabelText('Pieza y ubicación')).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('keeps free D&P inputs on the left and the selection read-only', async () => {
    const { container } = render(<Harness />);
    await screen.findByText('SUV · XL');
    expect(screen.getByRole('button', { name: /^D&P$/ })).toHaveTextContent(/^D&P$/);
    expect(screen.getByRole('button', { name: /^ACC$/ })).toHaveTextContent(/^ACC$/);
    expect(screen.getByRole('button', { name: /^MEC$/ })).toHaveTextContent(/^MEC$/);
    const left = within(container.querySelector('.reception-catalog') as HTMLElement);
    const right = container.querySelector('.reception-selected-items') as HTMLElement;
    expect(within(right).queryByRole('button', { name: 'Ítem libre' })).not.toBeInTheDocument();
    fireEvent.click(left.getByRole('button', { name: 'Ítem libre' }));
    fireEvent.change(left.getByLabelText('Descripción D&P'), { target: { value: 'Ajuste manual de puerta' } });
    fireEvent.change(left.getByLabelText('Precio unitario D&P'), { target: { value: '20000' } });
    expect(selected()).toHaveLength(0);
    fireEvent.click(left.getByRole('button', { name: 'Agregar' }));
    await waitFor(() => expect(selected()).toHaveLength(1));
    expect(selected()[0]).toMatchObject({ descripcion: 'Ajuste manual de puerta', division: 'DP', precioUnitario: '20000' });
    expect(right.querySelector('input,select,textarea')).toBeNull();
    expect(within(right).getByText('Ajuste manual de puerta')).toBeInTheDocument();
    fireEvent.click(within(right).getByRole('button', { name: 'Editar servicio D&P 1' }));
    fireEvent.change(left.getByLabelText('Descripción D&P'), { target: { value: 'Texto que se cancela' } });
    fireEvent.click(left.getByRole('button', { name: 'Cancelar edición' }));
    expect(selected()[0].descripcion).toBe('Ajuste manual de puerta');
    expect(right.querySelector('input,select,textarea')).toBeNull();
  });
});
