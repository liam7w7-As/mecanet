import { afterEach, describe, expect, it } from 'vitest';

import { trackModalViewport } from '../modal-viewport';

const originalViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');
const cleanups: Array<() => void> = [];
function fixture() {
  const viewport = Object.assign(new EventTarget(), { height: 760, width: 390, scale: 1, offsetTop: 0 });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
  const overlay = document.createElement('div');
  overlay.style.position = 'fixed';
  const panel = document.createElement('section');
  overlay.append(panel);
  document.body.append(overlay);
  return { viewport, overlay, panel };
}
afterEach(() => {
  cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
  document.body.replaceChildren();
  if (originalViewport) Object.defineProperty(window, 'visualViewport', originalViewport);
  else Reflect.deleteProperty(window, 'visualViewport');
});

describe('visible viewport for mobile dialogs', () => {
  it('follows keyboard resize and viewport movement without changing document scroll or fields', () => {
    const { viewport, overlay, panel } = fixture();
    const input = document.createElement('input'); input.value = 'Borrador sin guardar'; panel.append(input);
    cleanups.push(trackModalViewport(panel));
    expect(overlay.style.getPropertyValue('--modal-visible-height')).toBe('760px');
    viewport.height = 370; viewport.offsetTop = 42;
    viewport.dispatchEvent(new Event('resize'));
    expect(overlay.style.getPropertyValue('--modal-visible-height')).toBe('370px');
    expect(overlay.style.getPropertyValue('--modal-visible-top')).toBe('42px');
    viewport.offsetTop = 60; viewport.dispatchEvent(new Event('scroll'));
    expect(overlay.style.getPropertyValue('--modal-visible-top')).toBe('60px');
    expect(input.value).toBe('Borrador sin guardar');
  });

  it('respects pinch zoom and resumes sizing when the user returns to normal scale', () => {
    const { viewport, overlay, panel } = fixture();
    cleanups.push(trackModalViewport(panel));
    viewport.scale = 2; viewport.height = 380;
    viewport.dispatchEvent(new Event('resize'));
    expect(overlay.style.getPropertyValue('--modal-visible-height')).toBe('760px');
    viewport.scale = 1; viewport.height = 740;
    viewport.dispatchEvent(new Event('resize'));
    expect(overlay.style.getPropertyValue('--modal-visible-height')).toBe('740px');
  });

  it('releases tracking and restores existing frame styles after closing the modal', () => {
    const { viewport, overlay, panel } = fixture();
    overlay.style.setProperty('--modal-visible-height', '600px');
    const cleanup = trackModalViewport(panel);
    cleanup();
    viewport.height = 300; viewport.dispatchEvent(new Event('resize'));
    expect(overlay.style.getPropertyValue('--modal-visible-height')).toBe('600px');
    expect(overlay.hasAttribute('data-modal-viewport')).toBe(false);
    expect(panel.hasAttribute('data-modal-viewport-panel')).toBe(false);
    expect(overlay.style.getPropertyValue('--modal-visible-top')).toBe('');
  });

  it('does not treat a body-level dialog as a full-screen frame or change the body', () => {
    const { panel } = fixture();
    document.body.append(panel);
    cleanups.push(trackModalViewport(panel));
    expect(document.body.hasAttribute('data-modal-viewport')).toBe(false);
    expect(panel.hasAttribute('data-modal-viewport-panel')).toBe(false);
  });
});
