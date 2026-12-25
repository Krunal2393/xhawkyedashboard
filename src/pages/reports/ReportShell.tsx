import type { ReactNode } from 'react';
import { TableSkeleton, TopProgress } from '../../components/loaders/TableSkeleton';
import { AutoRefresh } from '../../components/report-grid/AutoRefresh';
import type { ReportData } from '../../hooks/useReportData';
import type { GridColumn } from '../../types/grid.types';
import type { LineRow } from '../../types/report.types';
import '../position-monitoring.css';

interface ReportShellProps {
  title: string;
  /** One line about the screen. Not shown at the moment (hidden to save height); kept so it can come back. */
  description: string;
  report: ReportData;
  /** Shown in the status bar, e.g. "14,763 lines → 86 clients". */
  footer?: ReactNode;
  children: ReactNode;
}

/** Page frame shared by the report screens: header, loading / error / empty states, notes, status bar. */
export function ReportShell({ title, report, footer, children }: ReportShellProps) {
  const { status, errorMessage, response, isFetching, reload } = report;
  const isEmpty = status === 'ready' && response !== null && response.rows.length === 0;

  return (
    <div className="pm">
      <header className="pm-header">
        <div>
          <h1>{title}</h1>
          {/* <p>{description}</p> */}
        </div>
        <div className="pm-header__actions">
          <AutoRefresh onRefresh={reload} busy={isFetching} updatedAt={response?.generatedAt ?? null} />
          <button type="button" className="pg-button" onClick={reload} disabled={isFetching}>
            {isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      {/* Refresh of data already on screen: a thin bar, the grid stays. */}
      <TopProgress active={isFetching && status === 'ready'} />

      {/* First load: the grid's shape as a shimmer placeholder, with the market loader on top. */}
      {status === 'loading' && <TableSkeleton label={`Loading ${title}…`} />}

      {status === 'error' && (
        <div className="pm-state" role="alert">
          <span className="pm-state__mark pm-state__mark--error">!</span>
          <h2>{title} could not be loaded</h2>
          <p>{errorMessage}</p>
          <button type="button" className="pg-button pg-button--primary" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {isEmpty && (
        <div className="pm-state">
          <span className="pm-state__mark">0</span>
          <h2>Nothing to show</h2>
          <p>The procedure returned no lines for the data that is loaded.</p>
          <button type="button" className="pg-button" onClick={reload}>
            Refresh
          </button>
        </div>
      )}

      {status === 'ready' && response && !isEmpty && (
        <>
          <main className="pm-grid">{children}</main>
          <footer className="pm-status">
            <span>Source: database · one request for this screen</span>
            {footer && <span>{footer}</span>}
            {/* Missing reference data: one short item here instead of a box above the grid. Hover to read. */}
            {response.notes.length > 0 && (
              <span className="pm-status__warning" tabIndex={0} title={response.notes.join('\n')}>
                {response.notes.length} data {response.notes.length === 1 ? 'note' : 'notes'}
              </span>
            )}
          </footer>
        </>
      )}
    </div>
  );
}

type ColumnOptions = Pick<GridColumn<LineRow>, 'tone' | 'total'> & {
  /** Procedure column to read when it differs from the column id. */
  field?: string;
};

/** Column that reads one field of a procedure line. */
export function column<Row extends LineRow = LineRow>(
  id: string,
  header: string,
  kind: GridColumn<Row>['kind'],
  width: number,
  options: ColumnOptions = {},
): GridColumn<Row> {
  const field = options.field ?? id;
  return { id, header, kind, width, tone: options.tone, total: options.total, getValue: (row) => row.values[field] ?? null };
}

/** Money column: two decimals, negatives coloured, summed in the totals row. */
export function money<Row extends LineRow = LineRow>(id: string, header: string, width = 132, total = true): GridColumn<Row> {
  return column<Row>(id, header, 'ratio', width, { tone: 'signed', total });
}

/** Profit / loss column: like money(), with profit in green and loss in red. */
export function mtm<Row extends LineRow = LineRow>(id: string, header: string, width = 132): GridColumn<Row> {
  return column<Row>(id, header, 'ratio', width, { tone: 'gain', total: true });
}

/** Quantity column, summed in the totals row. */
export function quantity<Row extends LineRow = LineRow>(id: string, header: string, width = 116): GridColumn<Row> {
  return column<Row>(id, header, 'quantity', width, { tone: 'signed', total: true });
}

/** The source system writes this date on rows that have no expiry (equity). */
const NO_EXPIRY = '1980-01-01';

/**
 * Expiry arrives as "2026-12-29 00:00:00"; the screens show the date part.
 * Equity rows carry the placeholder 1980-01-01, which is shown as blank.
 */
export function expiryColumn<Row extends LineRow = LineRow>(id: string, width = 104): GridColumn<Row> {
  return {
    id,
    header: 'Expiry',
    kind: 'text',
    width,
    getValue: (row) => {
      const value = row.values[id];
      if (typeof value !== 'string') return null;
      const date = value.slice(0, 10);
      return date === NO_EXPIRY ? null : date;
    },
  };
}

export const lineId = (row: LineRow): string => row.id;
