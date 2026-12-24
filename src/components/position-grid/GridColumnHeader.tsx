import type { GridColumn, SortDirection } from '../../types/grid.types';
import { isNumericKind } from '../../utils/gridFormat';

interface GridColumnHeaderProps<Row> {
  column: GridColumn<Row>;
  sortDirection: SortDirection | null;
  onSort: (columnId: string) => void;
}

const ARIA_SORT = { asc: 'ascending', desc: 'descending' } as const;

export function GridColumnHeader<Row>({ column, sortDirection, onSort }: GridColumnHeaderProps<Row>) {
  const numeric = isNumericKind(column.kind);
  return (
    <th
      scope="col"
      className={numeric ? 'pg-th pg-th--numeric' : 'pg-th'}
      aria-sort={sortDirection ? ARIA_SORT[sortDirection] : 'none'}
    >
      <button
        type="button"
        className="pg-th__button"
        onClick={() => onSort(column.id)}
        title={`Sort by ${column.header}`}
      >
        <span className="pg-th__label">{column.header}</span>
        <SortIcon direction={sortDirection} />
      </button>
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
