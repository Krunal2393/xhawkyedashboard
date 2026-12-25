import type { GridColumn } from '../../types/grid.types';
import { MAX_FROZEN, moveColumn, orderColumns, toggleColumn } from './gridSettings';
import type { ColumnLayout } from './gridSettings';
import { ToolbarPopover } from './ToolbarPopover';

interface ColumnSettingsProps<Row> {
  columns: readonly GridColumn<Row>[];
  layout: ColumnLayout;
  isDefault: boolean;
  onChange: (layout: ColumnLayout) => void;
  onReset: () => void;
}

/** Show / hide columns, move them up or down, and choose how many stay frozen. */
export function ColumnSettings<Row>({ columns, layout, isDefault, onChange, onReset }: ColumnSettingsProps<Row>) {
  const ordered = orderColumns(columns, layout);
  const hidden = new Set(layout.hidden);
  const shownCount = ordered.filter((column) => !hidden.has(column.id)).length;

  return (
    <ToolbarPopover
      label="Columns"
      badge={shownCount === columns.length ? undefined : `${shownCount} of ${columns.length}`}
      active={!isDefault}
      width={292}
      title="Columns"
    >
      {(close) => (
        <>
          <div className="rg-value-list rg-column-list">
            {ordered.map((column, index) => {
              const shown = !hidden.has(column.id);
              return (
                <div key={column.id} className="rg-column-item">
                  <label className="rg-value-option">
                    <input
                      type="checkbox"
                      checked={shown}
                      // The last visible column cannot be hidden.
                      disabled={shown && shownCount === 1}
                      onChange={() => onChange(toggleColumn(layout, column.id))}
                    />
                    <span title={column.header}>{column.header}</span>
                  </label>
                  <button
                    type="button"
                    className="pg-icon-button"
                    aria-label={`Move ${column.header} up`}
                    title="Move up"
                    disabled={index === 0}
                    onClick={() => onChange(moveColumn(columns, layout, column.id, -1))}
                  >
                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                      <path d="M1.5 6.5 5 3l3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="pg-icon-button"
                    aria-label={`Move ${column.header} down`}
                    title="Move down"
                    disabled={index === ordered.length - 1}
                    onClick={() => onChange(moveColumn(columns, layout, column.id, 1))}
                  >
                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                      <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>
          <label className="rg-setting-row">
            Freeze first
            <select value={layout.frozen} onChange={(event) => onChange({ ...layout, frozen: Number(event.target.value) })}>
              {Array.from({ length: MAX_FROZEN + 1 }, (_, count) => (
                <option key={count} value={count}>
                  {count === 0 ? 'none' : count}
                </option>
              ))}
            </select>
            {layout.frozen === 1 ? 'column' : 'columns'}
          </label>
          <div className="pg-filter-popover__actions">
            <button type="button" className="pg-button" disabled={isDefault} onClick={onReset}>
              Reset
            </button>
            <button type="button" className="pg-button pg-button--primary" onClick={close}>
              Close
            </button>
          </div>
        </>
      )}
    </ToolbarPopover>
  );
}
