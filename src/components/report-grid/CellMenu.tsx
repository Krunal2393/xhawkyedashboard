import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';

export interface CellMenuItem {
  label: string;
  hint?: string;
  onSelect: () => void;
}

interface CellMenuProps {
  x: number;
  y: number;
  items: CellMenuItem[];
  onClose: () => void;
}

/** Right-click menu of a grid cell. Closes on any click outside, Escape, scroll or resize. */
export function CellMenu({ x, y, items, onClose }: CellMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ top: y, left: x, visibility: 'hidden' });

  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    setStyle({
      top: Math.max(8, Math.min(y, window.innerHeight - box.height - 8)),
      left: Math.max(8, Math.min(x, window.innerWidth - box.width - 8)),
    });
    ref.current?.querySelector('button')?.focus();
  }, [x, y]);

  useEffect(() => {
    const handlePointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', handlePointer);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointer);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  return createPortal(
    <div ref={ref} className="rg-cell-menu" style={style} role="menu">
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          onClick={() => {
            item.onSelect();
            onClose();
          }}
        >
          <span>{item.label}</span>
          {item.hint && <kbd>{item.hint}</kbd>}
        </button>
      ))}
    </div>,
    document.body,
  );
}
