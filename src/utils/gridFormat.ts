import type { CellValue, ColumnKind, GridColumn, SortDirection } from '../types/grid.types';

const LOCALE = 'en-IN';

const quantityFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });
const priceFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const ratioFormat = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const currencyFormat = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const EMPTY_CELL = '—';

export function isNumericKind(kind: ColumnKind): boolean {
  return kind === 'quantity' || kind === 'price' || kind === 'ratio' || kind === 'currency';
}

export function formatQuantity(value: number): string {
  return quantityFormat.format(value);
}

export function formatCurrency(value: number): string {
  return currencyFormat.format(value);
}

export function formatCell(kind: ColumnKind, value: CellValue): string {
  if (value === null || value === '') return EMPTY_CELL;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return EMPTY_CELL;
    switch (kind) {
      case 'price':
        return priceFormat.format(value);
      case 'ratio':
        return ratioFormat.format(value);
      case 'currency':
        return currencyFormat.format(value);
      default:
        return quantityFormat.format(value);
    }
  }
  return String(value);
}

const collator = new Intl.Collator(LOCALE, { numeric: true, sensitivity: 'base' });

function compareValues(a: CellValue, b: CellValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return collator.compare(String(a), String(b));
}

/** Returns a sorted copy. Empty values always sink to the bottom. */
export function sortRows<Row>(
  rows: readonly Row[],
  column: GridColumn<Row>,
  direction: SortDirection,
): Row[] {
  const factor = direction === 'asc' ? 1 : -1;
  return [...rows].sort((left, right) => {
    const a = column.getValue(left);
    const b = column.getValue(right);
    const aEmpty = a === null || a === '';
    const bEmpty = b === null || b === '';
    if (aEmpty || bEmpty) return aEmpty === bEmpty ? 0 : aEmpty ? 1 : -1;
    return compareValues(a, b) * factor;
  });
}

/** Cycle used by every sortable header: none → ascending → descending → none. */
export function nextSortDirection(current: SortDirection | null): SortDirection | null {
  if (current === null) return 'asc';
  return current === 'asc' ? 'desc' : null;
}
