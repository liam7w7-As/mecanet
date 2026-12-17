import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type { CSSProperties, FocusEventHandler, PointerEventHandler, ReactNode, RefObject } from 'react';

interface Props {
  anchorRef: RefObject<HTMLElement>;
  id: string;
  label: string;
  role?: 'region' | 'menu';
  minWidth?: number;
  className?: string;
  connected?: boolean;
  colourTier?: string;
  onPlacementChange?: (placement: 'above' | 'below') => void;
  onPointerEnter?: PointerEventHandler<HTMLDivElement>;
  onPointerLeave?: PointerEventHandler<HTMLDivElement>;
  onBlurCapture?: FocusEventHandler<HTMLDivElement>;
  onClose: () => void;
  children: ReactNode;
}

const INLINE_CARD_QUERY = '(max-width: 767px), (hover: none) and (pointer: coarse)';

/** Desktop cards float outside the grid; touch cards expand in the page scroll. */
export default function WorkOrderCardPopover({ anchorRef, id, label, role = 'region', minWidth = 0, className = '', connected = false, colourTier, onPlacementChange, onPointerEnter, onPointerLeave, onBlurCapture, onClose, children }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [mobile, setMobile] = useState(() => window.matchMedia(INLINE_CARD_QUERY).matches);
  const inline = connected && mobile;
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' });
  const [placement, setPlacement] = useState<'above' | 'below'>('below');

  useEffect(() => {
    const media = window.matchMedia(INLINE_CARD_QUERY);
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;
    const trigger = document.activeElement;
    const update = () => {
      if (inline) {
        setPlacement('below');
        onPlacementChange?.('below');
        return;
      }
      const bounds = anchor.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const viewportHeight = window.innerHeight;
      if (bounds.bottom < 0 || bounds.top > viewportHeight) { onClose(); return; }
      const width = Math.min(Math.max(bounds.width || 300, minWidth), viewportWidth - 24);
      // Leave room for the mobile navigation; the extension scrolls independently.
      const navigation = document.querySelector('.redesign-shell > .tabbar')?.getBoundingClientRect();
      const bottomInset = navigation && navigation.height > 0 ? viewportHeight - navigation.top + 12 : 12;
      const availableBelow = viewportHeight - bounds.bottom - bottomInset;
      const availableAbove = bounds.top - 12;
      const upwards = availableBelow < Math.min(panel.scrollHeight, 240) && availableAbove > availableBelow;
      const maxHeight = Math.max(80, upwards ? availableAbove : availableBelow);
      const height = Math.min(panel.scrollHeight, maxHeight);
      const nextPlacement = upwards ? 'above' : 'below';
      setPlacement(nextPlacement);
      onPlacementChange?.(nextPlacement);
      setPosition({
        visibility: 'visible',
        width,
        maxHeight,
        left: Math.max(12, Math.min(bounds.left, viewportWidth - width - 12)),
        top: upwards ? Math.max(12, bounds.top - height + 1) : Math.max(12, bounds.bottom - 1),
      });
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.contains(event.target) && !panel.contains(event.target)) onClose();
    };
    const keyboard = (event: KeyboardEvent) => {
      if (role === 'menu' && panel.contains(document.activeElement) && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        const options = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const index = options.findIndex((button) => button === document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length;
        event.preventDefault();
        options[next]?.focus();
        return;
      }
      if (event.key !== 'Escape' || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
    const observer = inline || typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(anchor);
    observer?.observe(panel);
    update();
    if (role === 'menu') panel.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', keyboard);
    if (!inline) {
      window.addEventListener('resize', update);
      window.addEventListener('scroll', update, true);
    }
    return () => {
      observer?.disconnect();
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', keyboard);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [anchorRef, inline, minWidth, onClose, onPlacementChange, role]);

  const content = (
    <div ref={panelRef} id={id} role={role} aria-label={label} data-connected={connected || undefined} data-inline={inline || undefined} data-placement={placement} data-colour={colourTier} className={`workshop-card-popover ${className}`} style={inline ? undefined : position} onPointerOver={onPointerEnter} onPointerOut={(event) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) onPointerLeave?.(event); }} onBlurCapture={onBlurCapture}>
      {children}
    </div>
  );
  return inline ? content : createPortal(content, document.body);
}
