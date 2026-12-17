import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import FitDocumentPreview from '../FitDocumentPreview';

describe('FitDocumentPreview', () => {
  it('ajusta solo la vista al ancho del celular y conserva el tamaño físico del documento', () => {
    render(<><FitDocumentPreview><article style={{ width: 816 }}>Documento</article></FitDocumentPreview>
      <div id="unithor-print-portal" style={{ width: 816 }}>Exportación</div></>);
    const frame = screen.getByTestId('pdf-preview-fit-frame');
    const paper = frame.querySelector<HTMLElement>('.pdf-preview-fit-paper')!;
    const viewport = frame.querySelector<HTMLElement>('.pdf-preview-fit-window')!;
    Object.defineProperty(frame, 'clientWidth', { configurable: true, value: 288 });
    Object.defineProperty(paper, 'scrollHeight', { configurable: true, value: 2112 });
    act(() => { fireEvent(window, new Event('resize')); });
    expect(paper.style.width).toBe('816px');
    expect(paper.style.transform).toBe(`scale(${288 / 816})`);
    expect(viewport.style.width).toBe('288px');
    expect(Number.parseFloat(viewport.style.height)).toBeCloseTo(2112 * 288 / 816, 6);
    expect(document.getElementById('unithor-print-portal')).toHaveStyle({ width: '816px' });
    expect(document.getElementById('unithor-print-portal')?.style.transform).toBe('');
    Object.defineProperty(frame, 'clientWidth', { configurable: true, value: 1200 });
    act(() => { fireEvent(window, new Event('resize')); });
    expect(paper.style.transform).toBe('scale(1)');
    expect(viewport.style.width).toBe('816px');
    expect(viewport.style.height).toBe('2112px');
  });
});
