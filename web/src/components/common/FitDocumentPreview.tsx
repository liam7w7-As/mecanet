import { useLayoutEffect, useRef, useState } from 'react';

import type { ReactNode } from 'react';

const PAPER_WIDTH = 816;

/** Screen-only sizing. The independent official print/export portal stays at 96 DPI. */
export default function FitDocumentPreview({ children }: { children: ReactNode }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ scale: 1, height: 1056 });
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const paper = paperRef.current;
    if (!frame || !paper) return;
    const measure = () => {
      const scale = frame.clientWidth > 0 ? Math.min(1, frame.clientWidth / PAPER_WIDTH) : 1;
      const height = paper.scrollHeight || 1056;
      setSize((previous) => previous.scale === scale && previous.height === height ? previous : { scale, height });
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(frame);
    observer?.observe(paper);
    window.addEventListener('resize', measure);
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
  }, [children]);
  return <div ref={frameRef} className="pdf-preview-fit-frame" data-testid="pdf-preview-fit-frame" style={{ width: '100%', minWidth: 0 }}>
    <div className="pdf-preview-fit-window" style={{ position: 'relative', width: PAPER_WIDTH * size.scale,
      height: size.height * size.scale, maxWidth: '100%', marginInline: 'auto', overflow: 'hidden' }}>
      <div ref={paperRef} className="pdf-preview-fit-paper" style={{ position: 'absolute', top: 0, left: 0,
        width: PAPER_WIDTH, transform: `scale(${size.scale})`, transformOrigin: 'top left', display: 'flow-root' }}>
        {children}
      </div>
    </div>
  </div>;
}
