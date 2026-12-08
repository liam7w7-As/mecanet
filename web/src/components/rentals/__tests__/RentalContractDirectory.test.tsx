import { screen } from '@testing-library/react';
import { RENTAL_CONTRACT_STATE_LABELS } from '@unithor/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mount, response } from './phase3-fixtures';
import { booking, signInDirect } from './phase5-fixtures';
import { api } from '../../../lib/api';
import RentalContractDirectory from '../RentalContractDirectory';

import type { RentalContractState } from '@unithor/shared';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); signInDirect(); });
describe('Estados del directorio de contratos', () => {
  it.each(Object.keys(RENTAL_CONTRACT_STATE_LABELS) as RentalContractState[])('muestra solo la etiqueta contractual %s', async (contratoEstado) => {
    vi.mocked(api.get).mockResolvedValue(response({ items: [{ ...booking, contratoEstado }], total: 1, pageSize: 20 }));
    mount(<RentalContractDirectory tab="contrato" search="" page={1} onPage={vi.fn()} onOpen={vi.fn()} />);
    expect(await screen.findByText(RENTAL_CONTRACT_STATE_LABELS[contratoEstado])).toBeInTheDocument();
    expect(screen.queryByText('Pendiente', { exact: true })).not.toBeInTheDocument();
  });
  it('Documentos conserva el estado de reserva', async () => {
    vi.mocked(api.get).mockResolvedValue(response({ items: [{ ...booking, contratoEstado: 'activo' }], total: 1, pageSize: 20 }));
    mount(<RentalContractDirectory tab="documentos" search="" page={1} onPage={vi.fn()} onOpen={vi.fn()} />);
    expect(await screen.findByText('Pendiente', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText('Activo', { exact: true })).not.toBeInTheDocument();
  });
});
