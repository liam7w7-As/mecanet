import { fireEvent, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { mount, resource, response, signIn } from './phase3-fixtures';
import { api } from '../../../lib/api';
import RentalResourceLibrary from '../RentalResourceLibrary';

vi.mock('../../../lib/api', () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getCookie: vi.fn(), setSessionExpiredHandler: vi.fn() }));

it('combina categoría, actividad, envío y búsqueda; limpiar recupera todos los documentos', async () => {
  signIn();
  vi.mocked(api.get).mockResolvedValue(response({ items: [resource, { ...resource, id: 9, nombre: 'Seguro adicional', categoria: 'seguro', activo: false, envios: [] }], maxFileSizeMb: 1 }));
  mount(<RentalResourceLibrary />); await screen.findByText('Manual general');
  expect(screen.queryByLabelText('Tamaño')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'seguro' } });
  fireEvent.change(screen.getByLabelText('Estado del documento'), { target: { value: 'inactivo' } });
  fireEvent.change(screen.getByLabelText('Etapa de envío'), { target: { value: 'sin_envio' } });
  fireEvent.change(screen.getByLabelText('Buscar documento'), { target: { value: 'adicional' } });
  expect(screen.getByText('Seguro adicional')).toBeInTheDocument(); expect(screen.queryByText('Manual general')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Etapa de envío'), { target: { value: 'entrega' } });
  expect(screen.getByText('Sin documentos para estos filtros.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
  expect(screen.getByText('Seguro adicional')).toBeInTheDocument(); expect(screen.getByText('Manual general')).toBeInTheDocument();
});
