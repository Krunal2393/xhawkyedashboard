import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ToolbarPopoverProps {
  /** Text on the toolbar button. */
  label: string;
  /** Small value shown after the label, e.g. a count. */
  badge?: string;
  active?: boolean;
  width?: number;
  title: string;
  children: (close: () => void) => ReactNode;
}

/** A toolbar button that opens a small panel under it. Closes on outside click, Escape or resize. */
export function ToolbarPopover({ label, badge, active = false, width = 260, title, children }: ToolbarPopoverProps) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setStyle({ top: rect.bottom + 4, left, width });
  }, [open, width]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const handlePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      close();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', handlePointer);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', handlePointer);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={active ? 'rg-value-button is-active' : 'rg-value-button'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="rg-value-button__value">{label}</span>
        {badge && <span className="rg-value-button__label">{badge}</span>}
        <svg width="8" height="5" viewBox="0 0 8 5" aria-hidden="true">
          <path d="M0.5 0.5 4 4 7.5 0.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div ref={popoverRef} className="pg-filter-popover rg-value-popover" style={style} role="dialog" aria-label={title}>
            <span className="pg-filter-popover__title">{title}</span>
            {children(() => setOpen(false))}
          </div>,
          document.body,
        )}
    </>
  );
}
