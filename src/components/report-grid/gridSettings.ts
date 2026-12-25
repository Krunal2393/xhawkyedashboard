/**
 * What a user can change about a report grid and keep: the column layout, and
 * named views (a saved set of filters, sort and grouping). Pure functions —
 * the components only store and apply the results.
 */
import type { GridColumn, SortState } from '../../types/grid.types';
import type { ColumnFilters } from '../../utils/columnFilter';
import { sumDecimal } from '../../utils/positionCalculations';

export const MAX_FROZEN = 4;

export interface ColumnLayout {
  /** Column ids in display order. Ids missing here keep their default place at the end. */
  order: string[];
  hidden: string[];
  /** How many leading columns stay in place while scrolling sideways. */
  frozen: number;
  /** Widths the user dragged, by column id. Other columns keep their default width. */
  widths?: Record<string, number>;
}

export const MIN_COLUMN_WIDTH = 56;
export const MAX_COLUMN_WIDTH = 640;

export function columnWidth<Row>(column: GridColumn<Row>, layout: ColumnLayout): number {
  return layout.widths?.[column.id] ?? column.width;
}

/** Sets (or with `null` resets) the width of one column. */
export function resizeColumn(layout: ColumnLayout, id: string, width: number | null): ColumnLayout {
  const widths = { ...layout.widths };
  if (width === null) delete widths[id];
  else widths[id] = Math.round(Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, width)));
  return { ...layout, widths };
}

export function isDefaultLayout(layout: ColumnLayout, frozen: number): boolean {
  return layout.order.length === 0 && layout.hidden.length === 0 && layout.frozen === frozen && Object.keys(layout.widths ?? {}).length === 0;
}

export function defaultLayout(frozen: number): ColumnLayout {
  return { order: [], hidden: [], frozen };
}

/** Every column in the user's order (saved order first, then any new columns). */
export function orderColumns<Row>(columns: readonly GridColumn<Row>[], layout: Pick<ColumnLayout, 'order'>): GridColumn<Row>[] {
  const byId = new Map(columns.map((column) => [column.id, column]));
  const ordered: GridColumn<Row>[] = [];
  for (const id of layout.order) {
    const column = byId.get(id);
    if (column) {
      ordered.push(column);
      byId.delete(id);
    }
  }
  return [...ordered, ...byId.values()];
}

/** The columns to draw: ordered, without the hidden ones. Never empty. */
export function visibleColumns<Row>(columns: readonly GridColumn<Row>[], layout: Pick<ColumnLayout, 'order' | 'hidden'>): GridColumn<Row>[] {
  const ordered = orderColumns(columns, layout);
  const hidden = new Set(layout.hidden);
  const visible = ordered.filter((column) => !hidden.has(column.id));
  return visible.length > 0 ? visible : ordered.slice(0, 1);
}

export function moveColumn<Row>(columns: readonly GridColumn<Row>[], layout: ColumnLayout, id: string, offset: -1 | 1): ColumnLayout {
  const order = orderColumns(columns, layout).map((column) => column.id);
  const from = order.indexOf(id);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= order.length) return layout;
  [order[from], order[to]] = [order[to], order[from]];
  return { ...layout, order };
}

/** Drag and drop: puts column `fromId` at the place of column `toId`. */
export function moveColumnTo<Row>(columns: readonly GridColumn<Row>[], layout: ColumnLayout, fromId: string, toId: string): ColumnLayout {
  const order = orderColumns(columns, layout).map((column) => column.id);
  const from = order.indexOf(fromId);
  const to = order.indexOf(toId);
  if (from < 0 || to < 0 || from === to) return layout;
  order.splice(from, 1);
  order.splice(to, 0, fromId);
  return { ...layout, order };
}

export function toggleColumn(layout: ColumnLayout, id: string): ColumnLayout {
  const hidden = layout.hidden.includes(id) ? layout.hidden.filter((entry) => entry !== id) : [...layout.hidden, id];
  return { ...layout, hidden };
}

// --- Saved views -------------------------------------------------------------

export interface SavedView {
  name: string;
  search: string;
  /** Ticked values per column id. */
  valueFilters: Record<string, string[]>;
  columnFilters: ColumnFilters;
  sort: SortState | null;
  groupBy: string;
  /** Second grouping level, inside the first. */
  thenBy?: string;
  /** Every grouping level, outermost first. Views saved earlier only have groupBy / thenBy. */
  groups?: string[];
}

/** Adds a view, replacing one with the same name (case-insensitive). */
export function upsertView(views: readonly SavedView[], view: SavedView): SavedView[] {
  const key = view.name.trim().toLowerCase();
  return [...views.filter((entry) => entry.name.trim().toLowerCase() !== key), { ...view, name: view.name.trim() }];
}

// --- Grouping ----------------------------------------------------------------

export interface GroupRow<Row> {
  id: string;
  /** The shared value of the grouping column. */
  key: string;
  rows: Row[];
  /** Sum of every `total` column over the rows of the group. */
  totals: Record<string, number>;
}

export const BLANK_LABEL = '(blank)';

export const FLAG_LABELS = { on: 'Violation', off: 'Within limit' } as const;

export function valueLabel<Row>(column: GridColumn<Row>, row: Row): string {
  const value = column.getValue(row);
  if (column.kind === 'flag') return value === true ? FLAG_LABELS.on : FLAG_LABELS.off;
  return value === null || value === '' ? BLANK_LABEL : String(value);
}

/**
 * Groups rows by one column. Each group carries the sum of the columns marked
 * `total`, so a group row always equals the totals row of the rows inside it.
 */
export function groupRows<Row>(rows: readonly Row[], groupColumn: GridColumn<Row>, columns: readonly GridColumn<Row>[]): GroupRow<Row>[] {
  const buckets = new Map<string, Row[]>();
  for (const row of rows) {
    const key = valueLabel(groupColumn, row);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }
  const totalColumns = columns.filter((column) => column.total);
  return [...buckets].map(([key, groupedRows]) => {
    const totals: Record<string, number> = {};
    for (const column of totalColumns) totals[column.id] = sumDecimal(groupedRows.map((row) => column.getValue(row)));
    return { id: `group:${groupColumn.id}:${key}`, key, rows: groupedRows, totals };
  });
}

/** Columns of the grouped table: the group value, the row count, then every summed column. */
export function groupColumnsFor<Row>(groupColumn: GridColumn<Row>, columns: readonly GridColumn<Row>[], noun: string): GridColumn<GroupRow<Row>>[] {
  const countHeader = noun.charAt(0).toUpperCase() + noun.slice(1);
  return [
    { id: '__group', header: groupColumn.header, kind: 'text', width: Math.max(groupColumn.width, 150), getValue: (group) => group.key },
    { id: '__count', header: countHeader, kind: 'quantity', width: 110, total: true, getValue: (group) => group.rows.length },
    ...columns
      .filter((column) => column.total)
      .map<GridColumn<GroupRow<Row>>>((column) => ({
        id: column.id,
        header: column.header,
        kind: column.kind,
        width: column.width,
        tone: column.tone,
        total: true,
        getValue: (group) => group.totals[column.id] ?? null,
      })),
  ];
}
