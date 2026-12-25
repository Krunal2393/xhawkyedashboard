import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { GridColumn } from '../../types/grid.types';
import { getFilterType, isFilterActive } from '../../utils/columnFilter';
import type { ColumnFilterModel } from '../../utils/columnFilter';
import { formatCell } from '../../utils/gridFormat';
import { FilterConditions } from '../position-grid/GridColumnFilter';
import type { ColumnFilterChange } from '../position-grid/GridColumnFilter';
import { valueLabel } from './gridSettings';

const POPOVER_WIDTH = 264;
/** Values drawn at once; a column like Scrip Name has thousands, so the rest is reached by searching. */
const MAX_OPTIONS = 300;

type Tab = 'values' | 'conditions';

interface HeaderFilterProps<Row> {
  column: GridColumn<Row>;
  /** Every row of the grid (not only the filtered ones), so a ticked value never disappears from the list. */
  rows: readonly Row[];
  /** Ticked values. Empty means all values are shown. */
  selected: ReadonlySet<string>;
  onValuesChange: (columnId: string, selected: ReadonlySet<string>) => void;
  model: ColumnFilterModel | undefined;
  onConditionChange: ColumnFilterChange;
}

/**
 * The filter of one column, opened from the funnel in its header — as in the
 * desktop grid: a "Values" tab with a checkbox per value, and a "Text Filters"
 * / "Number Filters" tab with conditions. Both can be on at once.
 */
export function HeaderFilter<Row>({ column, rows, selected, onValuesChange, model, onConditionChange }: HeaderFilterProps<Row>) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const type = getFilterType(column.kind);
  const active = selected.size > 0 || (type !== 'boolean' && isFilterActive(type, model));

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={active ? 'pg-th__filter is-active' : 'pg-th__filter'}
        aria-label={`Filter ${column.header}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={active ? `${column.header} is filtered` : `Filter ${column.header}`}
        // The header itself can be dragged; the funnel is only ever clicked.
        draggable={false}
        onClick={() => setOpen((value) => !value)}
      >
        <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M1 2h10L7.25 6.5V10l-2.5 1V6.5Z" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <FilterPanel
          anchor={buttonRef.current}
          column={column}
          rows={rows}
          selected={selected}
          onValuesChange={onValuesChange}
          model={model}
          onConditionChange={onConditionChange}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

interface FilterPanelProps<Row> extends HeaderFilterProps<Row> {
  anchor: HTMLElement | null;
  onClose: () => void;
}

function FilterPanel<Row>({ anchor, column, rows, selected, onValuesChange, model, onConditionChange, onClose }: FilterPanelProps<Row>) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  const [tab, setTab] = useState<Tab>('values');
  const [query, setQuery] = useState('');
  const type = getFilterType(column.kind);
  const hasConditions = type !== 'boolean';

  useLayoutEffect(() => {
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left - 8, window.innerWidth - POPOVER_WIDTH - 8));
    setStyle({ top: rect.bottom + 8, left, width: POPOVER_WIDTH });
  }, [anchor]);

  useEffect(() => {
    const isInside = (target: EventTarget | null) =>
      target instanceof Node && (popoverRef.current?.contains(target) || anchor?.contains(target));
    const handlePointer = (event: PointerEvent) => {
      if (!isInside(event.target)) onClose();
    };
    const handleScroll = (event: Event) => {
      if (!isInside(event.target)) onClose();
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', handlePointer);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', handlePointer);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [anchor, onClose]);

  /** Distinct values of the column: `key` is what is filtered on, `text` what is shown. */
  const options = useMemo(() => {
    const found = new Map<string, { key: string; text: string; sort: number | string }>();
    for (const row of rows) {
      const key = valueLabel(column, row);
      if (found.has(key)) continue;
      const value = column.getValue(row);
      const numeric = typeof value === 'number' && Number.isFinite(value);
      found.set(key, { key, text: numeric ? formatCell(column.kind, value) : key, sort: numeric ? value : key });
    }
    const collator = new Intl.Collator('en-IN', { numeric: true, sensitivity: 'base' });
    return [...found.values()].sort((a, b) =>
      typeof a.sort === 'number' && typeof b.sort === 'number' ? a.sort - b.sort : collator.compare(String(a.sort), String(b.sort)),
    );
  }, [rows, column]);

  const found = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term ? options.filter((option) => option.text.toLowerCase().includes(term) || option.key.toLowerCase().includes(term)) : options;
  }, [options, query]);
  const visible = found.length > MAX_OPTIONS ? found.slice(0, MAX_OPTIONS) : found;

  // Ticking everything is the same as no filter.
  const commit = (next: Set<string>) => onValuesChange(column.id, next.size === options.length ? new Set() : next);

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (!next.delete(key)) next.add(key);
    commit(next);
  };

  const allFoundTicked = found.length > 0 && found.every((option) => selected.has(option.key));
  const toggleFound = () => {
    const next = new Set(selected);
    for (const option of found) {
      if (allFoundTicked) next.delete(option.key);
      else next.add(option.key);
    }
    commit(next);
  };

  const conditionActive = hasConditions && isFilterActive(type, model);
  const conditionsLabel = type === 'number' ? 'Number Filters' : 'Text Filters';

  return createPortal(
    <div ref={popoverRef} className="pg-filter-popover rg-value-popover rg-header-filter" style={style} role="dialog" aria-label={`Filter ${column.header}`}>
      <div className="rg-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'values'} className={tab === 'values' ? 'is-selected' : undefined} onClick={() => setTab('values')}>
          Values{selected.size > 0 ? ` (${selected.size})` : ''}
        </button>
        {hasConditions && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'conditions'}
            className={tab === 'conditions' ? 'is-selected' : undefined}
            onClick={() => setTab('conditions')}
          >
            {conditionsLabel}
            {conditionActive ? ' •' : ''}
          </button>
        )}
      </div>

      {tab === 'values' ? (
        <>
          <input
            className="rg-value-search"
            type="search"
            placeholder="Enter text to search…"
            aria-label={`Search ${column.header} values`}
            value={query}
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="rg-value-list">
            {found.length > 1 && (
              <label className="rg-value-option rg-value-option--all">
                <input type="checkbox" checked={allFoundTicked} onChange={toggleFound} />
                <span>{query ? `(All ${found.length} found)` : '(All)'}</span>
              </label>
            )}
            {visible.map((option) => (
              <label key={option.key} className="rg-value-option">
                <input type="checkbox" checked={selected.has(option.key)} onChange={() => toggle(option.key)} />
                <span title={option.text}>{option.text}</span>
              </label>
            ))}
            {found.length === 0 && <span className="rg-value-empty">No values found</span>}
            {found.length > visible.length && (
              <span className="rg-value-empty">
                Showing {visible.length} of {found.length} values. Type above to find the others.
              </span>
            )}
          </div>
        </>
      ) : (
        <FilterConditions columnId={column.id} type={type} model={model} onChange={onConditionChange} />
      )}

      <div className="pg-filter-popover__actions">
        <button
          type="button"
          className="pg-button"
          disabled={selected.size === 0 && !model}
          onClick={() => {
            if (selected.size > 0) onValuesChange(column.id, new Set());
            if (model) onConditionChange(column.id, null);
          }}
        >
          Clear Filter
        </button>
        <button type="button" className="pg-button pg-button--primary" onClick={onClose}>
          Close
        </button>
      </div>
    </div>,
    document.body,
  );
}
