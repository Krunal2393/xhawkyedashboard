export type ColumnKind = 'text' | 'quantity' | 'price' | 'ratio' | 'currency' | 'flag';

export type CellValue = string | number | boolean | null;

export interface GridColumn<Row> {
  id: string;
  header: string;
  kind: ColumnKind;
  /** Pixel width; tables use fixed layout so columns never jump on expand. */
  width: number;
  getValue: (row: Row) => CellValue;
  /**
   * 'signed' colours negatives, 'alert' colours any non-zero value,
   * 'gain' colours profit green and loss red (MTM / PNL columns).
   */
  tone?: 'signed' | 'alert' | 'gain';
  /** Show the sum of this column in the totals row (report grids). */
  total?: boolean;
  /** Makes the cell a link, e.g. to the same client on another screen. */
  getHref?: (row: Row) => string | null;
}

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  columnId: string;
  direction: SortDirection;
}

export type ViolationFilter = 'all' | 'violation' | 'clean';

export interface GridFilters {
  search: string;
  violation: ViolationFilter;
  zone: string;
  product: string;
  branch: string;
}
