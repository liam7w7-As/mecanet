import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkOrderCardPopover from '../WorkOrderCardPopover';

function Card({ connected = true }: { connected?: boolean }) {
  const anchorRef = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  return <article ref={anchorRef} aria-label="OT móvil">
    <button type="button" onClick={() => setOpen((value) => !value)}>Información</button>
    {open && <WorkOrderCardPopover anchorRef={anchorRef} id="card-information" label="Información de OT" connected={connected} onClose={() => setOpen(false)}>
      <button type="button">Gestionar trabajo</button>
    </WorkOrderCardPopover>}
  </article>;
}

function viewport(width: number, touch = false) {
  const media = Object.assign(new EventTarget(), {
    matches: width <= 767 || touch,
    media: '', onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(),
  });
  vi.spyOn(window, 'matchMedia').mockReturnValue(media as MediaQueryList);
  return (nextWidth: number) => act(() => {
    media.matches = nextWidth <= 767 || touch;
    media.dispatchEvent(new Event('change'));
  });
}

afterEach(() => vi.restoreAllMocks());

describe('Work-order card scroll placement', () => {
  it.each([320, 375, 390, 430])('expands inline at %ipx and keeps management in the page flow', (width) => {
    viewport(width);
    render(<Card />);
    const trigger = screen.getByRole('button', { name: 'Información' });
    trigger.focus();
    fireEvent.click(trigger);
    const card = screen.getByRole('article', { name: 'OT móvil' });
    const panel = within(card).getByRole('region', { name: 'Información de OT' });
    expect(panel).toHaveAttribute('data-inline', 'true');
    expect(panel.style.maxHeight).toBe('');
    expect(panel.style.top).toBe('');
    expect(within(panel).getByRole('button', { name: 'Gestionar trabajo' })).toBeInTheDocument();
    fireEvent.scroll(window);
    expect(panel).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(panel).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('expands inline on a touch tablet and closes on an outside press', () => {
    viewport(1024, true);
    render(<Card />);
    fireEvent.click(screen.getByRole('button', { name: 'Información' }));
    expect(within(screen.getByRole('article')).getByRole('region')).toHaveAttribute('data-inline', 'true');
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('retains desktop portal placement and responds to viewport changes while expanded', () => {
    const resize = viewport(1280);
    render(<Card />);
    fireEvent.click(screen.getByRole('button', { name: 'Información' }));
    expect(screen.getByRole('region').parentElement).toBe(document.body);
    expect(screen.getByRole('region').style.maxHeight).not.toBe('');
    resize(390);
    expect(within(screen.getByRole('article')).getByRole('region')).toHaveAttribute('data-inline', 'true');
    resize(1280);
    expect(screen.getByRole('region').parentElement).toBe(document.body);
    expect(screen.getByRole('region')).not.toHaveAttribute('data-inline');
  });

  it('keeps unconnected filter menus anchored on phones', () => {
    viewport(390);
    render(<Card connected={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Información' }));
    expect(screen.getByRole('region').parentElement).toBe(document.body);
    expect(screen.getByRole('region')).not.toHaveAttribute('data-inline');
  });
});
