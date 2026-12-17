/** Keep a dialog's fixed frame inside the visible area when a phone keyboard opens. */
export function trackModalViewport(panel: HTMLElement | null): () => void {
  const viewport = window.visualViewport;
  if (!panel || !viewport) return () => {};
  let frame = panel.parentElement;
  while (frame && frame !== document.body && window.getComputedStyle(frame).position !== 'fixed') {
    frame = frame.parentElement;
  }
  if (!frame || frame === document.body) return () => {};
  const overlay = frame;
  const previousFrame = overlay.getAttribute('data-modal-viewport');
  const previousPanel = panel.getAttribute('data-modal-viewport-panel');
  const previousHeight = overlay.style.getPropertyValue('--modal-visible-height');
  const previousTop = overlay.style.getPropertyValue('--modal-visible-top');
  overlay.setAttribute('data-modal-viewport', '');
  panel.setAttribute('data-modal-viewport-panel', '');
  const sync = () => {
    // Let pinch zoom remain a browser operation; do not shrink the dialog to fit it.
    if (Math.abs(viewport.scale - 1) > 0.01 || viewport.height <= 0) return;
    overlay.style.setProperty('--modal-visible-height', `${viewport.height}px`);
    overlay.style.setProperty('--modal-visible-top', `${Math.max(0, viewport.offsetTop)}px`);
  };
  sync();
  viewport.addEventListener('resize', sync);
  viewport.addEventListener('scroll', sync);
  window.addEventListener('resize', sync);
  return () => {
    viewport.removeEventListener('resize', sync);
    viewport.removeEventListener('scroll', sync);
    window.removeEventListener('resize', sync);
    if (previousFrame === null) overlay.removeAttribute('data-modal-viewport');
    else overlay.setAttribute('data-modal-viewport', previousFrame);
    if (previousPanel === null) panel.removeAttribute('data-modal-viewport-panel');
    else panel.setAttribute('data-modal-viewport-panel', previousPanel);
    if (previousHeight) overlay.style.setProperty('--modal-visible-height', previousHeight);
    else overlay.style.removeProperty('--modal-visible-height');
    if (previousTop) overlay.style.setProperty('--modal-visible-top', previousTop);
    else overlay.style.removeProperty('--modal-visible-top');
  };
}
