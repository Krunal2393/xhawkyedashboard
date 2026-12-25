import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { GridColumn, SortDirection } from '../../types/grid.types';
import { isNumericKind } from '../../utils/gridFormat';

interface GridColumnHeaderProps<Row> {
  column: GridColumn<Row>;
  sortDirection: SortDirection | null;
  onSort: (columnId: string) => void;
  /**
   * When given, the header can be dragged onto another header of the same grid
   * to move the column there. `scope` keeps drags from one grid out of another.
   */
  drag?: { scope: string; onMove: (fromId: string, toId: string) => void };
  /**
   * When given, the right edge of the header can be dragged to change the
   * column width. Double-click the edge to go back to the default (`null`).
   */
  onResize?: (columnId: string, width: number | null) => void;
  /** The column's filter button, shown at the right of the header. */
  filter?: ReactNode;
}

/** The column being dragged right now (the browser hides drag data until the drop). */
let dragging: { scope: string; columnId: string } | null = null;

/** Used by other drop targets (e.g. "Group by") to learn which column is in the air. */
export function getDraggedColumn(scope: string): string | null {
  return dragging && dragging.scope === scope ? dragging.columnId : null;
}

const ARIA_SORT = { asc: 'ascending', desc: 'descending' } as const;

export function GridColumnHeader<Row>({ column, sortDirection, onSort, drag, onResize, filter }: GridColumnHeaderProps<Row>) {
  const numeric = isNumericKind(column.kind);
  const [isTarget, setIsTarget] = useState(false);
  const [resizing, setResizing] = useState(false);
  const resizeStart = useRef<{ x: number; width: number } | null>(null);
  const endResize = () => {
    resizeStart.current = null;
    setResizing(false);
  };
  const accepts = () => !!drag && !!dragging && dragging.scope === drag.scope && dragging.columnId !== column.id;
  const classes = ['pg-th'];
  if (numeric) classes.push('pg-th--numeric');
  if (drag) classes.push('pg-th--draggable');
  if (filter) classes.push('pg-th--filterable');
  if (isTarget) classes.push('is-drop-target');
  if (resizing) classes.push('is-resizing');
  return (
    <th
      scope="col"
      className={classes.join(' ')}
      aria-sort={sortDirection ? ARIA_SORT[sortDirection] : 'none'}
      draggable={drag && !resizing ? true : undefined}
      onDragStart={
        drag &&
        ((event) => {
          dragging = { scope: drag.scope, columnId: column.id };
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', column.header);
        })
      }
      onDragEnd={
        drag &&
        (() => {
          dragging = null;
          setIsTarget(false);
        })
      }
      onDragOver={
        drag &&
        ((event) => {
          if (!accepts()) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          if (!isTarget) setIsTarget(true);
        })
      }
      onDragLeave={drag && (() => setIsTarget(false))}
      onDrop={
        drag &&
        ((event) => {
          setIsTarget(false);
          if (!accepts() || !dragging) return;
          event.preventDefault();
          drag.onMove(dragging.columnId, column.id);
          dragging = null;
        })
      }
    >
      <button
        type="button"
        className="pg-th__button"
        onClick={() => onSort(column.id)}
        title={drag ? `Sort by ${column.header}. Drag to move the column.` : `Sort by ${column.header}`}
      >
        <span className="pg-th__label">{column.header}</span>
        <SortIcon direction={sortDirection} />
      </button>
      {filter}
      {onResize && (
        <span
          className="pg-th__resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label={`Resize ${column.header}`}
          title="Drag to resize. Double-click to reset."
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            // Stops the header's own drag-to-move from starting.
            event.preventDefault();
            event.stopPropagation();
            const th = event.currentTarget.parentElement;
            if (!th) return;
            resizeStart.current = { x: event.clientX, width: th.getBoundingClientRect().width };
            event.currentTarget.setPointerCapture(event.pointerId);
            setResizing(true);
          }}
          onPointerMove={(event) => {
            const start = resizeStart.current;
            if (start) onResize(column.id, start.width + event.clientX - start.x);
          }}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => {
            event.stopPropagation();
            onResize(column.id, null);
          }}
        />
      )}
    </th>
  );
}

function SortIcon({ direction }: { direction: SortDirection | null }) {
  return (
    <svg
      className={direction ? 'pg-sort-icon is-active' : 'pg-sort-icon'}
      width="8"
      height="12"
      viewBox="0 0 8 12"
      aria-hidden="true"
    >
      <path d="M4 0.5 7.5 4.5H0.5Z" opacity={direction === 'desc' ? 0.25 : 1} />
      <path d="M4 11.5 0.5 7.5H7.5Z" opacity={direction === 'asc' ? 0.25 : 1} />
    </svg>
  );
}
