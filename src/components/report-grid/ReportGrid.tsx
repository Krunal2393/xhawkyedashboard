import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { useStoredState } from '../../hooks/useStoredState';
import type { GridColumn, SortState } from '../../types/grid.types';
import { applyColumnFilters, countActiveFilters } from '../../utils/columnFilter';
import type { ColumnFilterModel, ColumnFilters } from '../../utils/columnFilter';
import { formatCell, isNumericKind, nextSortDirection, sortRows } from '../../utils/gridFormat';
import { sumDecimal } from '../../utils/positionCalculations';
import { ExpandButton, GridCell } from '../position-grid/GridCell';
import { GridColumnHeader, getDraggedColumn } from '../position-grid/GridColumnHeader';
import { GridPagination } from '../position-grid/GridPagination';
import { CellMenu } from './CellMenu';
import { ColumnSettings } from './ColumnSettings';
import { buildExportTable, copyText, downloadCsv, downloadXlsx, exportCell, exportFileName, toClipboardText } from './exportGrid';
import { HeaderFilter } from './HeaderFilter';
import { highlightOf } from './gridInsights';
import type { HighlightRule, SummaryCard } from './gridInsights';
import {
  MAX_FROZEN,
  columnWidth,
  defaultLayout,
  groupColumnsFor,
  groupRows,
  isDefaultLayout,
  moveColumnTo,
  resizeColumn,
  upsertView,
  valueLabel,
  visibleColumns,
} from './gridSettings';
import type { ColumnLayout, GroupRow, SavedView } from './gridSettings';
import { HighlightRules } from './HighlightRules';
import { SavedViews } from './SavedViews';
import { ToolbarPopover } from './ToolbarPopover';
import '../position-grid/position-grid.css';
import './report-grid.css';

const EXPANDER_WIDTH = 36;
const MAX_GROUP_LEVELS = 4;
const EMPTY_SET: ReadonlySet<string> = new Set();
const NO_VIEWS: SavedView[] = [];
const NO_RULES: HighlightRule[] = [];
type ValueFilters = Record<string, ReadonlySet<string>>;

function toValueFilters(saved: Record<string, readonly string[]> | undefined): ValueFilters {
  return Object.fromEntries(Object.entries(saved ?? {}).map(([id, values]) => [id, new Set(values)]));
}

export interface ReportGridProps<Row> {
  rows: readonly Row[];
  /** Define outside the component (module constant) so rows can stay memoised. */
  columns: readonly GridColumn<Row>[];
  getRowId: (row: Row) => string;
  /** Plural noun for the counter, e.g. "clients". */
  noun: string;
  /** When given, every row can be expanded to show this content. */
  renderDetail?: (row: Row) => ReactNode;
  /** Renders as a framed panel inside an expanded row instead of filling the page. */
  nested?: { title: string; meta?: string };
  /** Table and pagination only, no frame or toolbar (used for the grouped table). */
  bare?: boolean;
  defaultPageSize?: number;
  /**
   * Turns on the things a user can keep — column layout, saved views and
   * highlight rules — plus export, and names where they are stored.
   * Give it to top-level grids only.
   */
  gridId?: string;
  /** Leading columns frozen until the user chooses otherwise. */
  defaultFrozen?: number;
  /** Cards above the toolbar, worked out from the rows that pass the filters. */
  summary?: (rows: readonly Row[]) => SummaryCard[];
  /** Extra class for a row, e.g. to mark a violation. */
  getRowClass?: (row: Row) => string | undefined;
  /** Value filters that are on when the grid opens (e.g. when arriving from another screen). */
  initialValueFilters?: Record<string, readonly string[]>;
  /** Set by the grid itself on the grids it nests under a group: the grouping levels still to apply. */
  groupChain?: readonly GridColumn<Row>[];
  /** Set by the grid itself on the grids it nests under a group. */
  highlightRules?: readonly HighlightRule[];
}

interface BodyRowProps<Row> {
  row: Row;
  id: string;
  columns: readonly GridColumn<Row>[];
  expanded: boolean;
  className: string;
  /** Column of the selected cell when it is in this row. */
  selectedColumnId: string | null;
  onToggle: (id: string) => void;
  renderDetail?: (row: Row) => ReactNode;
}

function BodyRowInner<Row>({ row, id, columns, expanded, className, selectedColumnId, onToggle, renderDetail }: BodyRowProps<Row>) {
  return (
    <Fragment>
      <tr className={className} data-row-id={id}>
        {renderDetail && (
          <td className="pg-td pg-td--expander">
            <ExpandButton expanded={expanded} label={`details of ${valueLabel(columns[0], row)}`} onClick={() => onToggle(id)} />
          </td>
        )}
        {columns.map((column) => (
          <GridCell key={column.id} column={column} row={row} selected={column.id === selectedColumnId} />
        ))}
      </tr>
      {expanded && renderDetail && (
        <tr className="pg-expansion">
          <td colSpan={columns.length + 1}>
            <div className="pg-nest">{renderDetail(row)}</div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

const BodyRow = memo(BodyRowInner) as typeof BodyRowInner;

interface CellRef {
  rowId: string;
  columnId: string;
}

/**
 * Generic report grid: sorting, per-column filters, checkbox value filters,
 * grouping (two levels), a totals row, a summary strip, row
 * highlight rules, copy, pagination, optional expandable rows, and — for
 * top-level grids — export plus a column layout and saved views that are kept.
 * It only ever works on the rows it is given — it never fetches.
 */
export function ReportGrid<Row>({
  rows,
  columns: allColumns,
  getRowId,
  noun,
  renderDetail,
  nested,
  bare = false,
  defaultPageSize = 25,
  gridId,
  defaultFrozen = 0,
  summary,
  getRowClass,
  initialValueFilters,
  groupChain,
  highlightRules,
}: ReportGridProps<Row>) {
  const storageKey = gridId ? `hawkeye-grid:${gridId}` : null;
  const initialLayout = useMemo(() => defaultLayout(defaultFrozen), [defaultFrozen]);
  const [layout, setLayout] = useStoredState<ColumnLayout>(storageKey && `${storageKey}:layout`, initialLayout);
  const [views, setViews] = useStoredState<SavedView[]>(storageKey && `${storageKey}:views`, NO_VIEWS);
  const [storedRules, setStoredRules] = useStoredState<HighlightRule[]>(storageKey && `${storageKey}:rules`, NO_RULES);
  const rules = highlightRules ?? storedRules;

  const [valueFilters, setValueFilters] = useState<ValueFilters>(() => toValueFilters(initialValueFilters));
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>({});
  const [sort, setSort] = useState<SortState | null>(null);
  /** Columns the rows are grouped by, outermost first (the chips in the group bar). */
  const [groupIds, setGroupIds] = useState<readonly string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<CellRef | null>(null);
  const [menu, setMenu] = useState<(CellRef & { x: number; y: number }) | null>(null);
  const [notice, setNotice] = useState('');

  const expandable = !!renderDetail;

  /** The columns drawn: the user's order, minus the hidden ones. Widths are kept apart so resizing never redraws the rows. */
  const { order, hidden } = layout;
  const columns = useMemo(() => visibleColumns(allColumns, { order, hidden }), [allColumns, order, hidden]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  /** Grouping levels from the outside in: the chips of the group bar, or handed down by the parent grid. */
  const chain = useMemo(
    () => groupChain ?? groupIds.flatMap((id) => allColumns.find((column) => column.id === id) ?? []),
    [groupChain, groupIds, allColumns],
  );
  const groupColumn = chain[0] ?? null;

  // Filters look at every column, including hidden ones, so hiding a column never changes the result.
  const filteredRows = useMemo(() => {
    const activeValueFilters = allColumns
      .map((column) => ({ column, ticked: valueFilters[column.id] }))
      .filter((entry) => entry.ticked && entry.ticked.size > 0);

    let result: readonly Row[] = rows;
    if (activeValueFilters.length > 0) {
      result = rows.filter((row) => {
        for (const { column, ticked } of activeValueFilters) {
          if (!ticked.has(valueLabel(column, row))) return false;
        }
        return true;
      });
    }
    return applyColumnFilters(result, allColumns as GridColumn<Row>[], columnFilters);
  }, [rows, allColumns, valueFilters, columnFilters]);

  const sortedRows = useMemo(() => {
    if (!sort) return filteredRows;
    const column = allColumns.find((c) => c.id === sort.columnId);
    return column ? sortRows(filteredRows, column, sort.direction) : filteredRows;
  }, [filteredRows, allColumns, sort]);

  // Totals cover every row that passes the filters, not just the visible page.
  const totals = useMemo(() => {
    const result = new Map<string, number>();
    for (const column of columns) {
      if (!column.total) continue;
      result.set(column.id, sumDecimal(sortedRows.map((row) => column.getValue(row))));
    }
    return result;
  }, [columns, sortedRows]);

  const cards = useMemo(() => (summary ? summary(sortedRows) : []), [summary, sortedRows]);

  // Grouping: one row per value of the chosen column, holding the rows that pass the filters.
  const groups = useMemo(
    () => (groupColumn ? groupRows(sortedRows, groupColumn, allColumns) : []),
    [groupColumn, sortedRows, allColumns],
  );
  const groupColumns = useMemo(
    () => (groupColumn ? groupColumnsFor(groupColumn, columns, noun) : []),
    [groupColumn, columns, noun],
  );

  const pageCount = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRows = useMemo(
    () => sortedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [sortedRows, currentPage, pageSize],
  );

  const columnFilterCount = useMemo(() => countActiveFilters(allColumns as GridColumn<Row>[], columnFilters), [allColumns, columnFilters]);
  const valueFilterCount = Object.values(valueFilters).filter((ticked) => ticked.size > 0).length;
  const filtersActive = columnFilterCount > 0 || valueFilterCount > 0;

  const handleColumnFilter = useCallback((columnId: string, model: ColumnFilterModel | null) => {
    setColumnFilters((current) => {
      const next = { ...current };
      if (model) next[columnId] = model;
      else delete next[columnId];
      return next;
    });
    setPage(1);
  }, []);

  const handleValueFilter = useCallback((columnId: string, ticked: ReadonlySet<string>) => {
    setValueFilters((current) => ({ ...current, [columnId]: ticked }));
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

  const handleReset = () => {
    setValueFilters({});
    setColumnFilters({});
    setPage(1);
  };

  const handleSaveView = (name: string) => {
    const savedValues: Record<string, string[]> = {};
    for (const [id, ticked] of Object.entries(valueFilters)) {
      if (ticked.size > 0) savedValues[id] = [...ticked];
    }
    setViews(upsertView(views, { name, search: '', valueFilters: savedValues, columnFilters, sort, groupBy: groupIds[0] ?? '', thenBy: groupIds[1], groups: [...groupIds] }));
  };

  const handleApplyView = (view: SavedView) => {
    setValueFilters(toValueFilters(view.valueFilters));
    setColumnFilters(view.columnFilters ?? {});
    setSort(view.sort ?? null);
    // Views saved before the group bar hold at most two levels in groupBy / thenBy.
    setGroupIds(view.groups ?? [view.groupBy, view.thenBy].filter((id): id is string => !!id));
    setPage(1);
  };

  // Column layout: drag a header onto another to move it, drag its edge to resize (top-level grids only).
  const headerDrag = useMemo(
    () =>
      gridId
        ? { scope: gridId, onMove: (fromId: string, toId: string) => setLayout(moveColumnTo(allColumns, layoutRef.current, fromId, toId)) }
        : undefined,
    [gridId, allColumns, setLayout],
  );
  const handleResize = useCallback(
    (columnId: string, width: number | null) => setLayout(resizeColumn(layoutRef.current, columnId, width)),
    [setLayout],
  );
  const [groupDropActive, setGroupDropActive] = useState(false);
  /** True while one of this grid's headers is being dragged: the group bar only shows then, or when rows are grouped. */
  const [headerDragging, setHeaderDragging] = useState(false);
  /** The header being dragged, when it can become a new grouping level. */
  const draggedGroupable = () => {
    const id = gridId ? getDraggedColumn(gridId) : null;
    return id && groupIds.length < MAX_GROUP_LEVELS && !groupIds.includes(id) ? id : null;
  };
  const addGroup = (id: string) => {
    if (id && !groupIds.includes(id) && groupIds.length < MAX_GROUP_LEVELS) setGroupIds([...groupIds, id]);
  };

  /** What is under a group row: the group's own rows, grouped again when a second level is chosen. */
  const restOfChain = useMemo(() => chain.slice(1), [chain]);
  const renderGroup = useCallback(
    (group: GroupRow<Row>) => (
      <ReportGrid
        rows={group.rows}
        columns={columns}
        getRowId={getRowId}
        noun={noun}
        renderDetail={renderDetail}
        getRowClass={getRowClass}
        groupChain={restOfChain}
        highlightRules={rules}
        nested={{ title: noun.charAt(0).toUpperCase() + noun.slice(1), meta: group.key }}
      />
    ),
    [columns, getRowId, noun, renderDetail, getRowClass, restOfChain, rules],
  );

  // --- Copy: click a cell, then Ctrl+C; or right-click for the menu -----------

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 1600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const findCell = (cell: CellRef) => {
    const row = pageRows.find((entry) => getRowId(entry) === cell.rowId);
    const column = columns.find((entry) => entry.id === cell.columnId);
    return row !== undefined && column ? { row, column } : null;
  };

  const copyCell = (cell: CellRef) => {
    const found = findCell(cell);
    if (!found) return;
    void copyText(toClipboardText([exportCell(found.column, found.row)])).then((done) => setNotice(done ? 'Cell copied' : 'Copy was blocked by the browser'));
  };

  const copyRow = (cell: CellRef, withHeaders: boolean) => {
    const found = findCell(cell);
    if (!found) return;
    const line = toClipboardText(columns.map((column) => exportCell(column, found.row)));
    const text = withHeaders ? `${toClipboardText(columns.map((column) => column.header))}\n${line}` : line;
    void copyText(text).then((done) => setNotice(done ? 'Row copied' : 'Copy was blocked by the browser'));
  };

  /** The data cell under a click, when it belongs to this table and not to a grid nested inside it. */
  const cellAt = (event: MouseEvent<HTMLTableSectionElement>): CellRef | null => {
    const target = event.target as HTMLElement;
    if (target.closest('button, a, input, select')) return null;
    const cell = target.closest('td');
    const row = cell?.parentElement as HTMLTableRowElement | null;
    if (!cell || !row || row.parentElement !== event.currentTarget) return null;
    const rowId = row.dataset.rowId;
    const column = columns[cell.cellIndex - (expandable ? 1 : 0)];
    return rowId !== undefined && column ? { rowId, columnId: column.id } : null;
  };

  const handleBodyClick = (event: MouseEvent<HTMLTableSectionElement>) => {
    const cell = cellAt(event);
    if (cell) setSelected(cell);
  };

  const handleBodyContextMenu = (event: MouseEvent<HTMLTableSectionElement>) => {
    const cell = cellAt(event);
    if (!cell) return;
    event.preventDefault();
    setSelected(cell);
    setMenu({ ...cell, x: event.clientX, y: event.clientY });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!selected || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'c') return;
    // Text the user marked with the mouse is copied by the browser as usual.
    if (window.getSelection()?.toString()) return;
    event.preventDefault();
    event.stopPropagation();
    copyCell(selected);
  };

  // --- Export -----------------------------------------------------------------

  const [exporting, setExporting] = useState(false);
  const handleExport = (format: 'csv' | 'xlsx') => {
    if (!gridId) return;
    const table = buildExportTable(columns, sortedRows, totals);
    if (format === 'csv') {
      downloadCsv(table, exportFileName(gridId, 'csv'));
      return;
    }
    setExporting(true);
    downloadXlsx(table, exportFileName(gridId, 'xlsx'), noun)
      .catch(() => setNotice('The Excel file could not be made'))
      .finally(() => setExporting(false));
  };

  // --- Layout of the table -----------------------------------------------------

  // Frozen columns: the expander plus the first N data columns stay put while scrolling sideways.
  const frozenColumns = Math.min(layout.frozen, MAX_FROZEN, columns.length - 1);
  const frozenCells = frozenColumns > 0 ? frozenColumns + (expandable ? 1 : 0) : 0;
  const widths = useMemo(() => columns.map((column) => columnWidth(column, layout)), [columns, layout]);
  const tableStyle = useMemo(() => {
    const cellWidths = [...(expandable ? [EXPANDER_WIDTH] : []), ...widths];
    const style: Record<string, string | number> = { minWidth: cellWidths.reduce((sum, width) => sum + width, 0) };
    let left = 0;
    for (let cell = 1; cell <= frozenCells; cell += 1) {
      style[`--rg-left-${cell}`] = `${left}px`;
      left += cellWidths[cell - 1];
    }
    return style as CSSProperties;
  }, [widths, expandable, frozenCells]);
  const tableClass = ['pg-table', ...Array.from({ length: frozenCells }, (_, index) => `rg-f${index + 1}`), frozenCells > 0 ? `rg-fl${frozenCells}` : '']
    .filter(Boolean)
    .join(' ');

  const columnSpan = columns.length + (expandable ? 1 : 0);
  const countLabel =
    (sortedRows.length === rows.length ? `${rows.length} ${noun}` : `${sortedRows.length} of ${rows.length} ${noun}`) +
    (groupColumn ? ` in ${groups.length} groups` : '');
  const allPageExpanded = pageRows.length > 0 && pageRows.every((row) => expanded.has(getRowId(row)));

  const toolbar = !bare && !nested && (
    <div className="pg-toolbar">
      {filtersActive && (
        <button type="button" className="pg-button pg-button--ghost" onClick={handleReset}>
          Clear filters
        </button>
      )}
      <div className="pg-toolbar__end">
        <span className="pg-toolbar__count" aria-live="polite">
          {notice || countLabel}
        </span>
        {gridId && (
          <>
            <SavedViews
              views={views}
              canSave={filtersActive || sort !== null || groupColumn !== null}
              onApply={handleApplyView}
              onSave={handleSaveView}
              onDelete={(name) => setViews(views.filter((view) => view.name !== name))}
            />
            <ColumnSettings
              columns={allColumns}
              layout={layout}
              isDefault={isDefaultLayout(layout, defaultFrozen)}
              onChange={setLayout}
              onReset={() => setLayout(initialLayout)}
            />
            <HighlightRules columns={allColumns} rules={storedRules} onChange={setStoredRules} />
            <ToolbarPopover label={exporting ? 'Exporting…' : 'Export'} width={232} title={`Export ${sortedRows.length} ${noun}`}>
              {(close) => (
                <>
                  <span className="rg-value-empty">The rows that pass the filters, in this order, with the columns on screen.</span>
                  <div className="rg-export-actions">
                    <button
                      type="button"
                      className="pg-button"
                      onClick={() => {
                        handleExport('csv');
                        close();
                      }}
                    >
                      CSV file
                    </button>
                    <button
                      type="button"
                      className="pg-button pg-button--primary"
                      disabled={exporting}
                      onClick={() => {
                        handleExport('xlsx');
                        close();
                      }}
                    >
                      Excel file
                    </button>
                  </div>
                </>
              )}
            </ToolbarPopover>
          </>
        )}
        {expandable && !groupColumn && (
          <>
            <button
              type="button"
              className="pg-button"
              title="Open every row on this page"
              disabled={allPageExpanded}
              onClick={() => setExpanded(new Set([...expanded, ...pageRows.map(getRowId)]))}
            >
              Expand all
            </button>
            <button type="button" className="pg-button" onClick={() => setExpanded(new Set())} disabled={expanded.size === 0}>
              Collapse all
            </button>
          </>
        )}
      </div>
    </div>
  );

  // The group bar of the desktop grid: drop a column header on it to group by that column.
  const groupBar = gridId && !bare && !nested && (chain.length > 0 || headerDragging) && (
    <div
      className={['rg-groupbar', chain.length === 0 && 'rg-groupbar--floating', groupDropActive && 'is-drop-target'].filter(Boolean).join(' ')}
      aria-label="Grouping"
      onDragOver={(event) => {
        if (!draggedGroupable()) return;
        event.preventDefault();
        if (!groupDropActive) setGroupDropActive(true);
      }}
      onDragLeave={() => setGroupDropActive(false)}
      onDrop={(event) => {
        setGroupDropActive(false);
        // The dragged header leaves the page once the rows are grouped, so its dragend never gets here.
        setHeaderDragging(false);
        const id = draggedGroupable();
        if (!id) return;
        event.preventDefault();
        addGroup(id);
      }}
    >
      {chain.length === 0 && <span className="rg-groupbar__hint">Drag a column header here to group by that column</span>}
      {chain.map((column, index) => (
        <Fragment key={column.id}>
          {index > 0 && (
            <span className="rg-groupbar__sep" aria-hidden="true">
              ›
            </span>
          )}
          <span className="rg-chip">
            {column.header}
            <button
              type="button"
              aria-label={`Stop grouping by ${column.header}`}
              title="Remove"
              onClick={() => setGroupIds(groupIds.filter((id) => id !== column.id))}
            >
              <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
                <path d="m2 2 6 6M8 2 2 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </span>
        </Fragment>
      ))}
      {/* Same thing without dragging; also the way to add a level once the table is grouped. */}
      {chain.length < MAX_GROUP_LEVELS && (
        <select className="rg-groupbar__add" value="" aria-label="Add a grouping level" onChange={(event) => addGroup(event.target.value)}>
          <option value="">{chain.length === 0 ? '+ Group by…' : '+ Add level'}</option>
          {allColumns
            .filter((column) => !groupIds.includes(column.id))
            .map((column) => (
              <option key={column.id} value={column.id}>
                {column.header}
              </option>
            ))}
        </select>
      )}
      {chain.length > 0 && (
        <button type="button" className="pg-link-button" onClick={() => setGroupIds([])}>
          Clear grouping
        </button>
      )}
    </div>
  );

  const table = groupColumn ? (
    // The grouped table is itself a grid: sortable, filterable, with its own totals row.
    <ReportGrid
      key={groupColumn.id}
      bare
      rows={groups}
      columns={groupColumns}
      getRowId={groupId}
      noun="groups"
      renderDetail={renderGroup}
      defaultPageSize={50}
      defaultFrozen={layout.frozen > 0 ? 1 : 0}
    />
  ) : (
    <div
      className={nested ? 'pg-scroll rg-scroll--nested' : 'pg-scroll pg-scroll--main'}
      tabIndex={0}
      role="region"
      aria-label={nested ? nested.title : `Table of ${noun}`}
      onKeyDown={handleKeyDown}
    >
      <table className={tableClass} style={tableStyle}>
        <colgroup>
          {expandable && <col style={{ width: EXPANDER_WIDTH }} />}
          {columns.map((column, index) => (
            <col key={column.id} style={{ width: widths[index] }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {expandable && <th className="pg-th pg-th--expander" aria-label="Expand" />}
            {columns.map((column) => (
              <GridColumnHeader
                key={column.id}
                column={column}
                sortDirection={sort?.columnId === column.id ? sort.direction : null}
                onSort={handleSort}
                drag={headerDrag}
                onResize={gridId ? handleResize : undefined}
                filter={
                  <HeaderFilter
                    column={column}
                    rows={rows}
                    selected={valueFilters[column.id] ?? EMPTY_SET}
                    onValuesChange={handleValueFilter}
                    model={columnFilters[column.id]}
                    onConditionChange={handleColumnFilter}
                  />
                }
              />
            ))}
          </tr>
        </thead>
        <tbody onClick={handleBodyClick} onContextMenu={handleBodyContextMenu}>
          {pageRows.map((row) => {
            const id = getRowId(row);
            const isExpanded = expandable && expanded.has(id);
            const color = rules.length > 0 ? highlightOf(row, rules, allColumns) : null;
            const className = ['pg-row', isExpanded ? 'is-expanded' : '', color ? `rg-hl rg-hl--${color}` : '', getRowClass?.(row) ?? '']
              .filter(Boolean)
              .join(' ');
            return (
              <BodyRow
                key={id}
                row={row}
                id={id}
                columns={columns}
                expanded={isExpanded}
                className={className}
                selectedColumnId={selected?.rowId === id ? selected.columnId : null}
                onToggle={handleToggle}
                renderDetail={renderDetail}
              />
            );
          })}
          {pageRows.length === 0 && (
            <tr className="pg-expansion">
              <td colSpan={columnSpan}>
                <div className="pg-nest pg-no-match">
                  <strong>No {noun} match these filters</strong>
                  <span>Widen or clear the filters in the column headers.</span>
                  {filtersActive && (
                    <button type="button" className="pg-button" onClick={handleReset}>
                      Clear filters
                    </button>
                  )}
                </div>
              </td>
            </tr>
          )}
        </tbody>
        {totals.size > 0 && sortedRows.length > 0 && (
          <tfoot>
            <tr>
              {expandable && <td className="rg-total" />}
              {columns.map((column, index) => {
                const total = totals.get(column.id);
                if (total === undefined) {
                  return (
                    <td key={column.id} className="rg-total">
                      {index === 0 ? 'Total' : ''}
                    </td>
                  );
                }
                const classes = ['rg-total'];
                if (isNumericKind(column.kind)) classes.push('pg-td--numeric');
                if (column.tone === 'gain' && total !== 0) classes.push(total < 0 ? 'is-negative' : 'is-positive');
                else if (column.tone === 'signed' && total < 0) classes.push('is-negative');
                return (
                  <td key={column.id} className={classes.join(' ')} title={`Sum of ${column.header}`}>
                    {formatCell(column.kind, total)}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        )}
      </table>
      {menu && (
        <CellMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Copy cell', hint: 'Ctrl+C', onSelect: () => copyCell(menu) },
            { label: 'Copy row', onSelect: () => copyRow(menu, false) },
            { label: 'Copy row with headers', onSelect: () => copyRow(menu, true) },
          ]}
        />
      )}
    </div>
  );

  const pagination = !groupColumn && sortedRows.length > 10 && (
    <GridPagination
      page={currentPage}
      pageCount={pageCount}
      pageSize={pageSize}
      totalRows={sortedRows.length}
      onPageChange={setPage}
      onPageSizeChange={(size) => {
        setPageSize(size);
        setPage(1);
      }}
    />
  );

  if (bare) {
    return (
      <div className="rg-bare">
        {table}
        {pagination}
      </div>
    );
  }

  if (nested) {
    return (
      // No toolbar on nested levels: the rows start right under the column names,
      // and each column is filtered from the funnel in its header.
      <section className="pg-panel pg-panel--detail" aria-label={nested.meta ? `${nested.title} of ${nested.meta}` : nested.title}>
        {table}
        {pagination}
      </section>
    );
  }

  return (
    <div
      className="pg"
      onDragStart={() => {
        // Not in the same tick: changing the page inside dragstart makes the browser cancel the drag.
        if (gridId && getDraggedColumn(gridId)) window.setTimeout(() => setHeaderDragging(true), 0);
      }}
      onDragEnd={() => {
        setHeaderDragging(false);
        setGroupDropActive(false);
      }}
    >
      {cards.length > 0 && (
        <dl className="rg-summary" aria-label="Summary of the rows shown">
          {cards.map((card) => (
            <div key={card.label} className={card.tone ? `is-${card.tone}` : undefined}>
              <dt>{card.label}</dt>
              <dd>{card.value}</dd>
              {card.hint && <span title={card.hint}>{card.hint}</span>}
            </div>
          ))}
        </dl>
      )}
      {toolbar}
      {/* Nothing grouped yet: the bar is laid over the toolbar from a zero-height anchor, so the table does not move. */}
      {groupBar && chain.length === 0 ? <div className="rg-groupbar-anchor">{groupBar}</div> : groupBar}
      {table}
      {pagination}
    </div>
  );
}

function groupId(group: { id: string }): string {
  return group.id;
}
