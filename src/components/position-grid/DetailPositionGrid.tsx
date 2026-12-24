import { Fragment, memo, useCallback, useMemo, useState } from 'react';
import type { GridColumn, SortState } from '../../types/grid.types';
import type { DetailGridRow } from '../../types/position.types';
import { applyColumnFilters, countActiveFilters } from '../../utils/columnFilter';
import type { ColumnFilterModel, ColumnFilters } from '../../utils/columnFilter';
import { nextSortDirection, sortRows } from '../../utils/gridFormat';
import { ExpandButton, GridCell } from './GridCell';
import { GridColumnFilter } from './GridColumnFilter';
import { GridColumnHeader } from './GridColumnHeader';
import { RawRecordsGrid } from './RawRecordsGrid';

/** Level 2 column definitions — independent from the main grid. */
const DETAIL_COLUMNS: GridColumn<DetailGridRow>[] = [
  { id: 'DEALERID', header: 'DEALERID', kind: 'text', width: 124, getValue: (r) => r.DEALERID },
  { id: 'SCRIPT', header: 'SCRIPT', kind: 'text', width: 204, getValue: (r) => r.SCRIPT },
  { id: 'IntradayBuyQty', header: 'Intraday Buy Qty', kind: 'quantity', width: 136, getValue: (r) => r.IntradayBuyQty },
  { id: 'IntradaySellQty', header: 'Intraday Sell Qty', kind: 'quantity', width: 136, getValue: (r) => r.IntradaySellQty },
  { id: 'BASE_POS', header: 'BASE_POS', kind: 'quantity', tone: 'signed', width: 108, getValue: (r) => r.BASE_POS },
  { id: 'CF_POSN', header: 'CF_POSN', kind: 'quantity', tone: 'signed', width: 108, getValue: (r) => r.CF_POSN },
  { id: 'LTP', header: 'LTP', kind: 'price', width: 116, getValue: (r) => r.LTP },
  { id: 'SPOT', header: 'SPOT', kind: 'price', width: 116, getValue: (r) => r.SPOT },
  { id: 'SPAN_DELTA', header: 'SPAN DELTA', kind: 'ratio', tone: 'signed', width: 112, getValue: (r) => r.SPAN_DELTA },
  { id: 'FutEqBasePosition', header: 'FutEqBasePosition', kind: 'quantity', tone: 'signed', width: 150, getValue: (r) => r.FutEqBasePosition },
  { id: 'FutEqEODPosition', header: 'FutEqEODPosition', kind: 'quantity', tone: 'signed', width: 150, getValue: (r) => r.FutEqEODPosition },
  { id: 'NewQty', header: 'NewQty', kind: 'quantity', tone: 'signed', width: 104, getValue: (r) => r.NewQty },
  { id: 'NewCurrentFutEqOI', header: 'NewCurrentFutEqOI', kind: 'quantity', width: 156, getValue: (r) => r.NewCurrentFutEqOI },
];

const EXPANDER_WIDTH = 36;
const TABLE_WIDTH = EXPANDER_WIDTH + DETAIL_COLUMNS.reduce((sum, column) => sum + column.width, 0);

interface DetailRowProps {
  row: DetailGridRow;
  expanded: boolean;
  onToggle: (id: string) => void;
}

const DetailRow = memo(function DetailRow({ row, expanded, onToggle }: DetailRowProps) {
  return (
    <Fragment>
      <tr className={expanded ? 'pg-row is-expanded' : 'pg-row'}>
        <td className="pg-td pg-td--expander">
          <ExpandButton
            expanded={expanded}
            label={`raw records for ${row.DEALERID} ${row.SCRIPT}`}
            onClick={() => onToggle(row.id)}
          />
        </td>
        {DETAIL_COLUMNS.map((column) => (
          <GridCell key={column.id} column={column} row={row} />
        ))}
      </tr>
      {expanded && (
        <tr className="pg-expansion">
          <td colSpan={DETAIL_COLUMNS.length + 1}>
            <div className="pg-nest">
              <RawRecordsGrid records={row.rawRecords} />
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
});

interface DetailPositionGridProps {
  rows: readonly DetailGridRow[];
  /** Shown in the panel header so the parent stays obvious while scrolling. */
  parentLabel: string;
}

/** Level 2 — dealer + script rows of one client + symbol. */
export function DetailPositionGrid({ rows, parentLabel }: DetailPositionGridProps) {
  const [sort, setSort] = useState<SortState | null>(null);
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>({});
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());

  const sortedRows = useMemo(() => {
    const filtered = applyColumnFilters(rows, DETAIL_COLUMNS, columnFilters);
    if (!sort) return filtered;
    const column = DETAIL_COLUMNS.find((c) => c.id === sort.columnId);
    return column ? sortRows(filtered, column, sort.direction) : filtered;
  }, [rows, sort, columnFilters]);

  const columnFilterCount = useMemo(() => countActiveFilters(DETAIL_COLUMNS, columnFilters), [columnFilters]);

  const handleColumnFilter = useCallback((columnId: string, model: ColumnFilterModel | null) => {
    setColumnFilters((current) => {
      const next = { ...current };
      if (model) next[columnId] = model;
      else delete next[columnId];
      return next;
    });
  }, []);

  const handleSort = useCallback((columnId: string) => {
    setSort((current) => {
      const direction = nextSortDirection(current?.columnId === columnId ? current.direction : null);
      return direction ? { columnId, direction } : null;
    });
  }, []);

  const handleToggle = useCallback((id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const recordCount = useMemo(() => rows.reduce((sum, row) => sum + row.rawRecords.length, 0), [rows]);

  return (
    <section className="pg-panel pg-panel--detail" aria-label={`Dealer and script detail for ${parentLabel}`}>
      <header className="pg-panel__header">
        <span className="pg-panel__title">Dealer / script detail</span>
        <span className="pg-panel__meta">
          {parentLabel} · {columnFilterCount > 0 && `${sortedRows.length} of `}
          {rows.length} {rows.length === 1 ? 'row' : 'rows'} · {recordCount} raw records
        </span>
        {columnFilterCount > 0 && (
          <button type="button" className="pg-link-button" onClick={() => setColumnFilters({})}>
            Clear column filters
          </button>
        )}
      </header>
      <div className="pg-scroll pg-scroll--detail" tabIndex={0} role="region" aria-label="Dealer and script detail table">
        <table className="pg-table" style={{ minWidth: TABLE_WIDTH }}>
          <colgroup>
            <col style={{ width: EXPANDER_WIDTH }} />
            {DETAIL_COLUMNS.map((column) => (
              <col key={column.id} style={{ width: column.width }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="pg-th pg-th--expander" aria-label="Expand" />
              {DETAIL_COLUMNS.map((column) => (
                <GridColumnHeader
                  key={column.id}
                  column={column}
                  sortDirection={sort?.columnId === column.id ? sort.direction : null}
                  onSort={handleSort}
                />
              ))}
            </tr>
            <tr className="pg-filter-row">
              <th className="pg-th pg-th--expander" />
              {DETAIL_COLUMNS.map((column) => (
                <GridColumnFilter key={column.id} column={column} model={columnFilters[column.id]} onChange={handleColumnFilter} />
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row) => (
              <DetailRow key={row.id} row={row} expanded={expanded.has(row.id)} onToggle={handleToggle} />
            ))}
            {sortedRows.length === 0 && (
              <tr>
                <td className="pg-td pg-td--empty" colSpan={DETAIL_COLUMNS.length + 1}>
                  No rows match the column filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
