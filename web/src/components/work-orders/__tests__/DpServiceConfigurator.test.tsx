import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { calculateDpWorkQuote, createDefaultDpConfiguration, dpQuoteInputSchema } from '@unithor/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { dpConfigurationKeys } from '../../../hooks/useDpConfiguration';
import { api } from '../../../lib/api';
import DpServiceConfigurator from '../DpServiceConfigurator';

import type { DpQuoteInput } from '@unithor/shared';
import type { AxiosResponse } from 'axios';

vi.mock('../../../lib/api', () => ({ api: { post: vi.fn() } }));
vi.mock('../../../hooks/useCatalogEvents', () => ({ useCatalogEvents: vi.fn() }));

const configuration = createDefaultDpConfiguration();
configuration.tables.find((entry) => entry.id === 'global_polishing')!.basePrice = 150000;
configuration.tables.find((entry) => entry.id === 'global_painting_open')!.basePrice = 250000;
const record = { revision: 2, configuration, updatedAt: '2026-11-24T12:00:00Z', lastEditor: null };
const vehicle = { dpBodyTypeId: 'suv', dpSizeId: 'XL' };

describe('D&P committed selections while a draft is open', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.post).mockImplementation(async (_url, input) => ({
      data: { quote: calculateDpWorkQuote(configuration, dpQuoteInputSchema.parse(input), 2) },
    }) as AxiosResponse);
  });

  it('excludes newly committed global operations from the preview request and preserves other operation discounts', async () => {
    const client = new QueryClient();
    client.setQueryData(dpConfigurationKeys.catalog, record);
    const onApply = vi.fn();
    const initial: DpQuoteInput = { configurationRevision: 2, bodyTypeId: 'suv', sizeId: 'XL', scope: 'global', operations: [
      { operationId: 'global_polishing' },
      { operationId: 'global_painting_open', descuentoTipo: 'fijo', descuentoValor: 5000 },
    ] };
    const view = (committedSelections: readonly DpQuoteInput[]) => <QueryClientProvider client={client}>
      <DpServiceConfigurator vehicle={vehicle} scope="global" initial={initial} committedSelections={committedSelections} onApply={onApply} />
    </QueryClientProvider>;
    const { rerender } = render(view([]));
    expect(screen.getByRole('checkbox', { name: 'Pulido completo' })).toBeChecked();
    rerender(view([{ ...initial, operations: [{ operationId: 'global_polishing' }] }]));
    expect(screen.queryByRole('checkbox', { name: 'Pulido completo' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Pintura completa con puertas abiertas' })).toBeChecked();
    expect(screen.getByText('1 seleccionados')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    await waitFor(() => expect(onApply).toHaveBeenCalledOnce());
    expect(api.post).toHaveBeenCalledWith('/catalog/dp/quote', { ...initial, operations: [initial.operations[1]] });
    expect(onApply.mock.calls[0][0]).toMatchObject({ precioUnitario: 245000, descuentoOperaciones: 5000 });
  });

  it('invalidates a piece draft when that exact location is committed and restores it on removal', () => {
    const client = new QueryClient();
    client.setQueryData(dpConfigurationKeys.catalog, record);
    const onApply = vi.fn();
    const initial: DpQuoteInput = { configurationRevision: 2, bodyTypeId: 'suv', sizeId: 'XL', scope: 'piece',
      pieceId: 'puerta', positionId: 'FL', operations: [{ operationId: 'painting_full' }] };
    const view = (committedSelections: readonly DpQuoteInput[]) => <QueryClientProvider client={client}>
      <DpServiceConfigurator vehicle={vehicle} scope="piece" initial={initial} committedSelections={committedSelections} onApply={onApply} />
    </QueryClientProvider>;
    const { rerender } = render(view([]));
    expect(screen.getByRole('button', { name: 'Agregar' })).toBeEnabled();
    rerender(view([initial]));
    expect(screen.getByLabelText('Pieza y ubicación')).toHaveValue('');
    expect(within(screen.getByLabelText('Pieza y ubicación')).queryByRole('option', { name: 'Puerta · Delantera izquierda' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Agregar' })).not.toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    rerender(view([]));
    expect(screen.getByLabelText('Pieza y ubicación')).toHaveValue(JSON.stringify(['puerta', 'FL']));
    expect(screen.getByLabelText('Pintura')).toHaveValue('painting_full');
    expect(screen.getByRole('button', { name: 'Agregar' })).toBeEnabled();
  });
});
