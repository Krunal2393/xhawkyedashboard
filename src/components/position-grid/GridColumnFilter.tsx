import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { GridColumn } from '../../types/grid.types';
import {
  NUMBER_OPERATORS,
  TEXT_OPERATORS,
  defaultOperator,
  describeFilter,
  getFilterType,
  isConditionComplete,
  isFilterActive,
  operatorNeedsValue,
} from '../../utils/columnFilter';
import type { ColumnFilterModel, FilterCondition, FilterOperator, FilterType } from '../../utils/columnFilter';

export type ColumnFilterChange = (columnId: string, model: ColumnFilterModel | null) => void;

interface GridColumnFilterProps<Row> {
  column: GridColumn<Row>;
  model: ColumnFilterModel | undefined;
  onChange: ColumnFilterChange;
}

const POPOVER_WIDTH = 244;

/**
 * Filter cell that sits under a column header: a quick filter box plus a
 * button that opens the advanced conditions (operator, second condition,
 * AND / OR).
 */
function GridColumnFilterInner<Row>({ column, model, onChange }: GridColumnFilterProps<Row>) {
  const type = getFilterType(column.kind);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const active = isFilterActive(type, model);
  const close = useCallback(() => setOpen(false), []);

  if (type === 'boolean') {
    const selected = model?.conditions[0]?.value ?? '';
    return (
      <th className="pg-th pg-th--filter">
        <select
          className={active ? 'pg-filter-input is-active' : 'pg-filter-input'}
          aria-label={`Filter ${column.header}`}
          value={selected}
          onChange={(event) =>
            onChange(
              column.id,
              event.target.value === ''
                ? null
                : { join: 'AND', conditions: [{ operator: 'equals', value: event.target.value }] },
            )
          }
        >
          <option value="">All</option>
          <option value="true">Violation</option>
          <option value="false">Within limit</option>
        </select>
      </th>
    );
  }

  const first = model?.conditions[0];
  // The box is directly editable only while the filter is one plain value.
  const editable =
    !model || (model.conditions.length === 1 && operatorNeedsValue(first!.operator) && first!.operator !== 'inRange');
  const boxValue = editable ? (first?.value ?? '') : describeFilter(type, model!);

  const handleQuickChange = (value: string) => {
    const operator = first?.operator ?? defaultOperator(type);
    if (value === '' && operator === defaultOperator(type)) onChange(column.id, null);
    else onChange(column.id, { join: 'AND', conditions: [{ operator, value }] });
  };

  return (
    <th className="pg-th pg-th--filter">
      <div className="pg-filter">
        <input
          className={active ? 'pg-filter-input is-active' : 'pg-filter-input'}
          type="text"
          inputMode={type === 'number' ? 'decimal' : undefined}
          aria-label={`Filter ${column.header}`}
          title={editable ? undefined : boxValue}
          value={boxValue}
          readOnly={!editable}
          onChange={(event) => handleQuickChange(event.target.value)}
          onClick={editable ? undefined : () => setOpen(true)}
        />
        <button
          ref={buttonRef}
          type="button"
          className={active ? 'pg-filter-button is-active' : 'pg-filter-button'}
          aria-label={`Advanced filter for ${column.header}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          title="Advanced filter"
          onClick={() => setOpen((value) => !value)}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M1 2h10L7.25 6.5V10l-2.5 1V6.5Z" fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {open && (
        <FilterPopover
          anchorRef={buttonRef}
          header={column.header}
          columnId={column.id}
          type={type}
          model={model}
          onChange={onChange}
          onClose={close}
        />
      )}
    </th>
  );
}

export const GridColumnFilter = memo(GridColumnFilterInner) as typeof GridColumnFilterInner;

interface FilterPopoverProps {
  anchorRef: RefObject<HTMLButtonElement | null>;
  header: string;
  columnId: string;
  type: FilterType;
  model: ColumnFilterModel | undefined;
  onChange: ColumnFilterChange;
  onClose: () => void;
}

/**
 * Rendered in a portal with fixed positioning so it is never clipped by the
 * grid's scroll containers. Closes on outside click, Escape, scroll or resize.
 */
function FilterPopover({ anchorRef, header, columnId, type, model, onChange, onClose }: FilterPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.right - POPOVER_WIDTH, window.innerWidth - POPOVER_WIDTH - 8));
    setStyle({ top: rect.bottom + 6, left, width: POPOVER_WIDTH });
  }, [anchorRef]);

  useEffect(() => {
    const anchor = anchorRef.current;
    const isInside = (target: EventTarget | null) =>
      target instanceof Node && (popoverRef.current?.contains(target) || anchor?.contains(target));
    const onPointerDown = (event: MouseEvent) => {
      if (!isInside(event.target)) onClose();
    };
    const onScroll = (event: Event) => {
      if (!isInside(event.target)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        anchor?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [anchorRef, onClose]);

  const blank: FilterCondition = { operator: defaultOperator(type), value: '' };
  const conditions = model?.conditions ?? [blank];
  const join = model?.join ?? 'AND';
  const showSecond = isConditionComplete(type, conditions[0]);

  const updateCondition = (index: number, patch: Partial<FilterCondition>) => {
    const next = [conditions[0], ...(index === 1 || conditions[1] ? [conditions[1] ?? blank] : [])];
    next[index] = { ...next[index], ...patch };
    onChange(columnId, { join, conditions: next });
  };

  return createPortal(
    <div ref={popoverRef} className="pg-filter-popover" role="dialog" aria-label={`Filter ${header}`} style={style}>
      <div className="pg-filter-popover__title">{header}</div>
      <ConditionEditor type={type} condition={conditions[0]} autoFocus onChange={(patch) => updateCondition(0, patch)} />
      {showSecond && (
        <>
          <div className="pg-filter-join" role="radiogroup" aria-label="Combine conditions">
            {(['AND', 'OR'] as const).map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name={`join-${columnId}`}
                  checked={join === option}
                  onChange={() => onChange(columnId, { join: option, conditions })}
                />
                {option}
              </label>
            ))}
          </div>
          <ConditionEditor type={type} condition={conditions[1] ?? blank} onChange={(patch) => updateCondition(1, patch)} />
        </>
      )}
      <div className="pg-filter-popover__actions">
        <button type="button" className="pg-button pg-button--ghost" onClick={() => onChange(columnId, null)} disabled={!model}>
          Reset
        </button>
        <button type="button" className="pg-button" onClick={onClose}>
          Done
        </button>
      </div>
    </div>,
    document.body,
  );
}

interface ConditionEditorProps {
  type: FilterType;
  condition: FilterCondition;
  autoFocus?: boolean;
  onChange: (patch: Partial<FilterCondition>) => void;
}

function ConditionEditor({ type, condition, autoFocus, onChange }: ConditionEditorProps) {
  const operators = type === 'number' ? NUMBER_OPERATORS : TEXT_OPERATORS;
  const numeric = type === 'number';
  return (
    <div className="pg-filter-condition">
      <select
        aria-label="Condition"
        value={condition.operator}
        onChange={(event) => onChange({ operator: event.target.value as FilterOperator })}
      >
        {operators.map((operator) => (
          <option key={operator.value} value={operator.value}>
            {operator.label}
          </option>
        ))}
      </select>
      {operatorNeedsValue(condition.operator) && (
        <input
          type="text"
          inputMode={numeric ? 'decimal' : undefined}
          aria-label={condition.operator === 'inRange' ? 'From' : 'Value'}
          placeholder={condition.operator === 'inRange' ? 'From' : numeric ? 'Number…' : 'Text…'}
          value={condition.value}
          autoFocus={autoFocus}
          onChange={(event) => onChange({ value: event.target.value })}
        />
      )}
      {condition.operator === 'inRange' && (
        <input
          type="text"
          inputMode="decimal"
          aria-label="To"
          placeholder="To"
          value={condition.valueTo ?? ''}
          onChange={(event) => onChange({ valueTo: event.target.value })}
        />
      )}
    </div>
  );
}
