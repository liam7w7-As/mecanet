import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { blobText, cardPhoto, dragMask, mockCardRaster, pickCard } from './rental-card-test-helpers';
import RentalCardCapture from '../RentalCardCapture';

const confirmation = () => screen.getByRole('checkbox', { name: /Confirmo que la imagen/ });
const prepare = () => screen.getByRole('button', { name: 'Preparar imagen enmascarada' });

describe('Foto privada de tarjeta · aislamiento y confirmación', () => {
  let raster: ReturnType<typeof mockCardRaster>;
  beforeEach(() => { raster = mockCardRaster(); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it.each(['Cámara · Tarjeta de crédito', 'Galería · Tarjeta de crédito'])('mantiene el original local desde %s y exige confirmación antes de emitir un JPEG nuevo', async (input) => {
    const onPick = vi.fn();
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'send');
    const log = vi.spyOn(console, 'log'); const info = vi.spyOn(console, 'info'); const debug = vi.spyOn(console, 'debug');
    render(<RentalCardCapture disabled={false} maxFileSizeMb={8} onPick={onPick} />);
    expect(screen.getByLabelText(input)).toHaveAttribute('accept', 'image/jpeg,image/png,image/webp');
    const original = pickCard(cardPhoto(), input);
    raster.load();
    expect(raster.urls.get(raster.images[0].src)).toBe(original);
    expect(screen.queryByText(original.name)).not.toBeInTheDocument();
    expect(onPick).not.toHaveBeenCalled();
    expect(prepare()).toBeDisabled(); fireEvent.click(prepare());
    expect(raster.toBlob).not.toHaveBeenCalled();
    expect(confirmation()).not.toBeChecked();
    fireEvent.click(confirmation()); fireEvent.click(prepare());
    await waitFor(() => expect(onPick).toHaveBeenCalledOnce());
    const file = onPick.mock.calls[0][0] as File;
    expect(file).toBeInstanceOf(File); expect(file).not.toBe(original);
    expect(file.name).toBe('tarjeta-enmascarada.jpg'); expect(file.type).toBe('image/jpeg');
    expect(await blobText(file)).toBe(await blobText(raster.encoded));
    expect(await blobText(file)).not.toContain('private-source');
    expect(fetch).not.toHaveBeenCalled(); expect(xhr).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled(); expect(info).not.toHaveBeenCalled(); expect(debug).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(raster.images[0].src);
  });

  it.each([
    new File(['pdf'], 'card.pdf', { type: 'application/pdf' }),
    new File(['svg'], 'card.svg', { type: 'image/svg+xml' }),
    new File(['image'], 'card.jpg'),
    new File([], 'empty.jpg', { type: 'image/jpeg' }),
    new File([new Uint8Array(1024 * 1024 + 1)], 'large.jpg', { type: 'image/jpeg' }),
  ])('rechaza archivos inválidos sin abrirlos ni enviarlos: $name', (file) => {
    const onPick = vi.fn();
    render(<RentalCardCapture disabled={false} maxFileSizeMb={1} onPick={onPick} />);
    pickCard(file);
    expect(screen.getByRole('alert')).toHaveTextContent('No se admiten PDF');
    expect(URL.createObjectURL).not.toHaveBeenCalled(); expect(onPick).not.toHaveBeenCalled();
  });

  it('conserva la banda inicial, añade rectángulos opacos y vuelve a exigir confirmación al cambiar máscaras', async () => {
    const onPick = vi.fn();
    render(<RentalCardCapture disabled={false} maxFileSizeMb={8} onPick={onPick} />);
    pickCard(); raster.load();
    fireEvent.click(confirmation());
    const canvas = dragMask();
    expect(confirmation()).not.toBeChecked(); expect(prepare()).toBeDisabled();
    const previewOps = raster.operations.get(canvas)!;
    expect(previewOps.slice(-3)).toEqual([
      { kind: 'image', args: [0, 0, 1000, 600] },
      { kind: 'fill', color: '#000000', args: [0, 130, 1000, 364] },
      { kind: 'fill', color: '#000000', args: [98, 28, 304, 94] },
    ]);
    fireEvent.click(confirmation()); fireEvent.click(prepare());
    await waitFor(() => expect(onPick).toHaveBeenCalledOnce());
    const exportedCanvas = raster.toBlob.mock.instances[0] as unknown as HTMLCanvasElement;
    expect(exportedCanvas).not.toBe(canvas);
    expect(raster.operations.get(exportedCanvas)).toEqual(previewOps.slice(-4));
    expect(raster.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.92);
  });

  it('deshacer y reemplazar foto invalidan la confirmación; mantiene el scroll dentro del editor', () => {
    const onPick = vi.fn();
    render(<RentalCardCapture disabled={false} maxFileSizeMb={8} onPick={onPick} />);
    const bodyOverflow = document.body.style.overflow;
    pickCard(); raster.load(); dragMask(); fireEvent.click(confirmation());
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer máscara' }));
    expect(confirmation()).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Deshacer máscara' })).toBeDisabled();
    fireEvent.click(confirmation()); pickCard(); raster.load();
    expect(confirmation()).not.toBeChecked();
    const region = screen.getByRole('region', { name: 'Editor de máscaras de tarjeta' });
    expect(region).toHaveClass('max-h-72', 'overflow-auto', 'overscroll-contain');
    expect(region).not.toHaveClass('touch-none');
    expect(screen.getByRole('img')).toHaveClass('touch-none');
    expect(document.body.style.overflow).toBe(bodyOverflow);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('no usa el original como respaldo si falla la decodificación o la exportación', async () => {
    const onPick = vi.fn();
    render(<RentalCardCapture disabled={false} maxFileSizeMb={8} onPick={onPick} />);
    pickCard(); act(() => { raster.images.at(-1)!.dispatchEvent(new Event('error')); });
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo abrir');
    pickCard(); raster.load();
    raster.toBlob.mockImplementationOnce((done) => done(null));
    fireEvent.click(confirmation()); fireEvent.click(prepare());
    await screen.findByText('No se pudo preparar la imagen enmascarada. Prueba con otra foto.');
    expect(onPick).not.toHaveBeenCalled();
  });

  it('bloquea selección al estar deshabilitado y descarta la exportación si pierde permiso o se desmonta', async () => {
    const onPick = vi.fn();
    const view = render(<RentalCardCapture disabled maxFileSizeMb={8} onPick={onPick} />);
    pickCard(); expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Cámara' })).toBeDisabled();
    view.rerender(<RentalCardCapture disabled={false} maxFileSizeMb={8} onPick={onPick} />);
    pickCard(); raster.load();
    let finish!: BlobCallback;
    raster.toBlob.mockImplementation((done) => { finish = done; });
    fireEvent.click(confirmation()); fireEvent.click(prepare());
    view.rerender(<RentalCardCapture disabled maxFileSizeMb={8} onPick={onPick} />);
    await act(async () => { finish(raster.encoded); });
    expect(onPick).not.toHaveBeenCalled();
    view.rerender(<RentalCardCapture disabled={false} maxFileSizeMb={8} onPick={onPick} />);
    fireEvent.click(prepare()); view.unmount();
    await act(async () => { finish(raster.encoded); });
    expect(onPick).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });
});
