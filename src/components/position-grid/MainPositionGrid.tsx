import { Fragment, memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import type { GridColumn, GridFilters, SortState } from '../../types/grid.types';
import type { MainGridRow } from '../../types/position.types';
import { applyColumnFilters, countActiveFilters } from '../../utils/columnFilter';
import type { ColumnFilterModel, ColumnFilters } from '../../utils/columnFilter';
import { nextSortDirection, sortRows } from '../../utils/gridFormat';
import { DetailPositionGrid } from './DetailPositionGrid';
import { ExpandButton, GridCell } from './GridCell';
import { GridColumnFilter } from './GridColumnFilter';
import { GridColumnHeader } from './GridColumnHeader';
import { GridPagination } from './GridPagination';
import { DEFAULT_FILTERS, GridToolbar, hasActiveFilters } from './GridToolbar';
import './position-grid.css';

/** Level 1 column definitions, in the order the business specified. */
const MAIN_COLUMNS: GridColumn<MainGridRow>[] = [
  { id: 'ClientID', header: 'ClientID', kind: 'text', width: 104, getValue: (r) => r.ClientID },
  { id: 'Symbol', header: 'Symbol', kind: 'text', width: 112, getValue: (r) => r.Symbol },
  { id: 'NAME', header: 'NAME', kind: 'text', width: 150, getValue: (r) => r.NAME },
  { id: 'FutEqBasePosition', header: 'FutEqBasePosition', kind: 'quantity', tone: 'signed', width: 134, getValue: (r) => r.FutEqBasePosition },
  { id: 'Zone', header: 'Zone', kind: 'text', width: 72, getValue: (r) => r.Zone },
  { id: 'FutEqEODPosition', header: 'FutEqEODPosition', kind: 'quantity', tone: 'signed', width: 134, getValue: (r) => r.FutEqEODPosition },
  { id: 'BranchId', header: 'BranchId', kind: 'text', width: 88, getValue: (r) => r.BranchId },
  { id: 'ViolationFlag', header: 'ViolationFlag', kind: 'flag', width: 116, getValue: (r) => r.ViolationFlag },
  { id: 'FAMILY', header: 'FAMILY', kind: 'text', width: 120, getValue: (r) => r.FAMILY },
  { id: 'ViolationQty', header: 'ViolationQty', kind: 'quantity', tone: 'alert', width: 104, getValue: (r) => r.ViolationQty },
  { id: 'Product', header: 'Product', kind: 'text', width: 104, getValue: (r) => r.Product },
  { id: 'PENALTY', header: 'PENALTY', kind: 'currency', tone: 'alert', width: 124, getValue: (r) => r.PENALTY },
];

const EXPANDER_WIDTH = 36;
const TABLE_WIDTH = EXPANDER_WIDTH + MAIN_COLUMNS.reduce((sum, column) => sum + column.width, 0);
const SEARCH_FIELDS = ['ClientID', 'NAME', 'Symbol', 'FAMILY', 'BranchId'] as const;

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

interface MainRowProps {
  row: MainGridRow;
  expanded: boolean;
  onToggle: (id: string) => void;
}

/**
 * Memoised: toggling one row re-renders that row only. The detail grid is
 * mounted lazily, from data already in memory — no request is made.
 */
const MainRow = memo(function MainRow({ row, expanded, onToggle }: MainRowProps) {
  const classes = ['pg-row'];
  if (row.ViolationFlag) classes.push('is-violation');
  if (expanded) classes.push('is-expanded');

  return (
    <Fragment>
      <tr className={classes.join(' ')}>
        <td className="pg-td pg-td--expander">
          <ExpandButton expanded={expanded} label={`details for ${row.ClientID} ${row.Symbol}`} onClick={() => onToggle(row.id)} />
        </td>
        {MAIN_COLUMNS.map((column) => (
          <GridCell key={column.id} column={column} row={row} />
        ))}
      </tr>
      {expanded && (
        <tr className="pg-expansion">
          <td colSpan={MAIN_COLUMNS.length + 1}>
            <div className="pg-nest">
              <DetailPositionGrid rows={row.details} parentLabel={`${row.ClientID} · ${row.Symbol}`} />
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
});

interface MainPositionGridProps {
  rows: readonly MainGridRow[];
}

/** Level 1 — one row per client + symbol, with sorting, filtering and paging. */
export function MainPositionGrid({ rows }: MainPositionGridProps) {
  const [filters, setFilters] = useState<GridFilters>(DEFAULT_FILTERS);
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>({});
  const [sort, setSort] = useState<SortState | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());

  // Typing stays responsive on large datasets; filtering catches up a frame later.
  const searchTerm = useDeferredValue(filters.search).trim().toLowerCase();

  const options = useMemo(
    () => ({
      zones: uniqueSorted(rows.map((r) => r.Zone)),
      products: uniqueSorted(rows.map((r) => r.Product)),
      branches: uniqueSorted(rows.map((r) => r.BranchId)),
    }),
    [rows],
  );

  const violationCount = useMemo(() => rows.reduce((count, r) => count + (r.ViolationFlag ? 1 : 0), 0), [rows]);

  const filteredRows = useMemo(() => {
    const { violation, zone, product, branch } = filters;
    const toolbarActive = !!searchTerm || violation !== 'all' || !!zone || !!product || !!branch;
    const base = !toolbarActive ? rows : rows.filter((row) => {
      if (violation === 'violation' && !row.ViolationFlag) return false;
      if (violation === 'clean' && row.ViolationFlag) return false;
      if (zone && row.Zone !== zone) return false;
      if (product && row.Product !== product) return false;
      if (branch && row.BranchId !== branch) return false;
      if (searchTerm && !SEARCH_FIELDS.some((field) => row[field].toLowerCase().includes(searchTerm))) return false;
      return true;
    });
    return applyColumnFilters(base, MAIN_COLUMNS, columnFilters);
  }, [rows, filters, searchTerm, columnFilters]);

  const columnFilterCount = useMemo(() => countActiveFilters(MAIN_COLUMNS, columnFilters), [columnFilters]);

  const sortedRows = useMemo(() => {
    if (!sort) return filteredRows;
    const column = MAIN_COLUMNS.find((c) => c.id === sort.columnId);
    return column ? sortRows(filteredRows, column, sort.direction) : filteredRows;
  }, [filteredRows, sort]);

  const pageCount = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);

  const pageRows = useMemo(
    () => sortedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [sortedRows, currentPage, pageSize],
  );

  const handleFilterChange = useCallback((patch: Partial<GridFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  }, []);

  const handleReset = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
    setColumnFilters({});
    setPage(1);
  }, []);

  const handleColumnFilter = useCallback((columnId: string, model: ColumnFilterModel | null) => {
    setColumnFilters((current) => {
      const next = { ...current };
      if (model) next[columnId] = model;
      else delete next[columnId];
      return next;
    });
    setPage(1);
  }, []);

  const handleSort = useCallback((columnId: string) => {
    setSort((current) => {
      const direction = nextSortDirection(current?.columnId === columnId ? current.direction : null);
      return direction ? { columnId, direction } : null;
    });
    setPage(1);
  }, []);

  const handleToggle = useCallback((id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const handleExpandPage = useCallback(() => {
    setExpanded((current) => {
      const next = new Set(current);
      for (const row of pageRows) next.add(row.id);
      return next;
    });
  }, [pageRows]);

  const handleCollapseAll = useCallback(() => setExpanded(new Set()), []);

  const handlePageSizeChange = useCallback((size: number) => {
    setPageSize(size);
    setPage(1);
  }, []);

  return (
    <div className="pg">
      <GridToolbar
        filters={filters}
        options={options}
        violationCount={violationCount}
        totalCount={rows.length}
        matchCount={filteredRows.length}
        expandedCount={expanded.size}
        columnFilterCount={columnFilterCount}
        onChange={handleFilterChange}
        onReset={handleReset}
        onExpandPage={handleExpandPage}
        onCollapseAll={handleCollapseAll}
      />

      <div className="pg-scroll pg-scroll--main" tabIndex={0} role="region" aria-label="Positions by client and symbol">
        <table className="pg-table" style={{ minWidth: TABLE_WIDTH }}>
          <colgroup>
            <col style={{ width: EXPANDER_WIDTH }} />
            {MAIN_COLUMNS.map((column) => (
              <col key={column.id} style={{ width: column.width }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="pg-th pg-th--expander" aria-label="Expand" />
              {MAIN_COLUMNS.map((column) => (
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
              {MAIN_COLUMNS.map((column) => (
                <GridColumnFilter key={column.id} column={column} model={columnFilters[column.id]} onChange={handleColumnFilter} />
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => (
              <MainRow key={row.id} row={row} expanded={expanded.has(row.id)} onToggle={handleToggle} />
            ))}
            {pageRows.length === 0 && (
              <tr className="pg-expansion">
                <td colSpan={MAIN_COLUMNS.length + 1}>
                  <div className="pg-nest pg-no-match">
                    <strong>No positions match these filters</strong>
                    <span>Try a different search term or widen the filters.</span>
                    {(hasActiveFilters(filters) || columnFilterCount > 0) && (
                      <button type="button" className="pg-button" onClick={handleReset}>
                        Clear filters
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <GridPagination
        page={currentPage}
        pageCount={pageCount}
        pageSize={pageSize}
        totalRows={sortedRows.length}
        onPageChange={setPage}
        onPageSizeChange={handlePageSizeChange}
      />
    </div>
  );
}
