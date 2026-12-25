import type { GridColumn } from '../../types/grid.types';
import { formatCell, isNumericKind } from '../../utils/gridFormat';

interface GridCellProps<Row> {
  column: GridColumn<Row>;
  row: Row;
  /** The cell the user clicked (what Ctrl+C copies). */
  selected?: boolean;
}

export function GridCell<Row>({ column, row, selected = false }: GridCellProps<Row>) {
  const value = column.getValue(row);

  if (column.kind === 'flag') {
    return (
      <td className={selected ? 'pg-td is-selected' : 'pg-td'}>
        {value === true ? (
          <span className="pg-flag pg-flag--violation">Violation</span>
        ) : (
          <span className="pg-flag pg-flag--clear">Within limit</span>
        )}
      </td>
    );
  }

  const classes = ['pg-td'];
  if (selected) classes.push('is-selected');
  if (isNumericKind(column.kind)) {
    classes.push('pg-td--numeric');
    if (typeof value === 'number') {
      if (value === 0) classes.push('is-zero');
      else if (column.tone === 'alert') classes.push('is-alert');
      else if (column.tone === 'gain') classes.push(value < 0 ? 'is-negative' : 'is-positive');
      else if (column.tone === 'signed' && value < 0) classes.push('is-negative');
    }
  }

  const text = formatCell(column.kind, value);
  const href = column.getHref?.(row) ?? null;
  return (
    <td className={classes.join(' ')} title={column.kind === 'text' ? text : undefined}>
      {href ? (
        <a className="pg-cell-link" href={href}>
          {text}
        </a>
      ) : (
        text
      )}
    </td>
  );
}

interface ExpandButtonProps {
  expanded: boolean;
  label: string;
  onClick: () => void;
}

export function ExpandButton({ expanded, label, onClick }: ExpandButtonProps) {
  return (
    <button
      type="button"
      className="pg-expand"
      aria-expanded={expanded}
      aria-label={`${expanded ? 'Collapse' : 'Expand'} ${label}`}
      onClick={onClick}
    >
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
