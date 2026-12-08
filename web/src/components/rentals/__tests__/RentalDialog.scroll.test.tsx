import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mount, record, resource, response, signIn } from './phase3-fixtures';
import { quoteVehicle } from './rental-quotation-fixtures';
import { api } from '../../../lib/api';
import RentalConfigurationPanel from '../RentalConfigurationPanel';
import RentalQuotationForm from '../RentalQuotationForm';

vi.mock('../../../lib/api', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
  getCookie: vi.fn(), setSessionExpiredHandler: vi.fn(),
}));

function expectScrollBody(dialog: HTMLElement, title: string) {
  const scroll = within(dialog).getByRole('region', { name: `Contenido de ${title}` });
  expect(scroll).toHaveAttribute('tabindex', '0');
  const footer = within(dialog).getByRole('button', { name: 'Cancelar' }).closest('footer');
  expect(footer).not.toBeNull();
  expect(scroll).not.toContainElement(footer);
  expect(scroll.parentElement).toBe(footer?.parentElement);
  scroll.focus();
  expect(scroll).toHaveFocus();
  return scroll;
}

describe('Rent a Car · cuerpos desplazables', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    signIn();
    vi.mocked(api.get).mockImplementation(async (url) => response(
      url === '/rent-a-car/resources' ? { items: [resource], maxFileSizeMb: 8 } : record(),
    ));
  });

  it('mantiene la última fila de configuración dentro del scroll accesible y las acciones fuera al cambiar de pestaña', async () => {
    const longRecord = record();
    for (let index = 0; index < 40; index += 1) {
      longRecord.configuration.conceptos.push({
        id: `extra-${index}`, nombre: `Extra ${index}`, categoria: 'extra', cobro: 'unico', precio: 1000, activo: true,
      });
    }
    vi.mocked(api.get).mockResolvedValue(response(longRecord));
    mount(<RentalConfigurationPanel onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Configuración Rent a Car' });
    const scroll = expectScrollBody(dialog, 'Configuración Rent a Car');
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Conceptos y extras' }));
    const lastInput = await screen.findByLabelText(`Nombre del concepto ${longRecord.configuration.conceptos.length}`);
    expect(scroll).toContainElement(lastInput);
    expect(lastInput).toHaveValue('Extra 39');
    fireEvent.click(within(dialog).getByRole('tab', { name: 'Lugares' }));
    expect(scroll).toContainElement(screen.getByLabelText('Nombre del lugar 3'));
    expect(within(dialog).getByRole('button', { name: 'Guardar configuración' }).closest('footer'))
      .not.toBeNull();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('conserva el scroll del padre y su bloqueo al cerrar el editor de documentos superpuesto', async () => {
    const onClose = vi.fn();
    const view = mount(<RentalConfigurationPanel onClose={onClose} />);
    const parent = screen.getByRole('dialog', { name: 'Configuración Rent a Car' });
    const parentScroll = expectScrollBody(parent, 'Configuración Rent a Car');
    fireEvent.click(within(parent).getByRole('tab', { name: 'Documentos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Editar Manual general' }));
    const child = screen.getByRole('dialog', { name: 'Editar documento' });
    const childScroll = expectScrollBody(child, 'Editar documento');
    expect(childScroll).toContainElement(within(child).getByLabelText('Reemplazar archivo'));
    fireEvent.keyDown(childScroll, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Editar documento' })).not.toBeInTheDocument();
    expect(parentScroll).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(onClose).not.toHaveBeenCalled();
    view.unmount();
    expect(document.body.style.overflow).not.toBe('hidden');
    expect(document.documentElement.style.overflow).not.toBe('hidden');
  });

  it('ofrece scroll por teclado en la foto ampliada y conserva la cotización al cerrarla', async () => {
    mount(<RentalQuotationForm vehicles={[quoteVehicle]} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: `Ampliar foto de ${quoteVehicle.patente}` }));
    const photoDialog = screen.getByRole('dialog', { name: 'Foto del vehículo' });
    const photoScroll = expectScrollBody(photoDialog, 'Foto del vehículo');
    expect(photoScroll).toContainElement(within(photoDialog).getByRole('img'));
    fireEvent.keyDown(photoScroll, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Foto del vehículo' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Nueva cotización' })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
  });
});
