import { useMemo } from 'react';
import { TableSkeleton, TopProgress } from '../components/loaders/TableSkeleton';
import { MainPositionGrid } from '../components/position-grid/MainPositionGrid';
import { AutoRefresh } from '../components/report-grid/AutoRefresh';
import { usePositionData } from '../hooks/usePositionData';
import { POSITION_API_SOURCE } from '../services/positionApi';
import type { ProcessedPositionData } from '../types/position.types';
import { formatCurrency, formatQuantity } from '../utils/gridFormat';
import { sumDecimal } from '../utils/positionCalculations';
import './position-monitoring.css';

export function PositionMonitoring() {
  const { status, errorMessage, data, processingMs, apiCallCount, isFetching, updatedAt, reload } = usePositionData();

  return (
    <div className="pm">
      <header className="pm-header">
        <div>
          <h1>MWPL Ban Monitoring</h1>
          <p>Futures-equivalent positions in banned scrips by client, with dealer and trade drill-down.</p>
        </div>
        <div className="pm-header__actions">
          <AutoRefresh onRefresh={reload} busy={isFetching} updatedAt={updatedAt} />
          <button type="button" className="pg-button" onClick={reload} disabled={isFetching}>
            {isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      <TopProgress active={isFetching && status === 'ready'} />

      {status === 'loading' && <LoadingState />}

      {status === 'error' && (
        <div className="pm-state" role="alert">
          <span className="pm-state__mark pm-state__mark--error">!</span>
          <h2>Positions could not be loaded</h2>
          <p>{errorMessage}</p>
          <button type="button" className="pg-button pg-button--primary" onClick={reload}>
            Try again
          </button>
        </div>
      )}

      {status === 'ready' && data && data.rows.length === 0 && (
        <div className="pm-state">
          <span className="pm-state__mark">0</span>
          <h2>No positions to show</h2>
          <p>No client holds or traded a scrip that is currently in the ban period.</p>
          <button type="button" className="pg-button" onClick={reload}>
            Refresh
          </button>
        </div>
      )}

      {status === 'ready' && data && data.rows.length > 0 && (
        <>
          <SummaryStrip data={data} />
          <main className="pm-grid">
            <MainPositionGrid rows={data.rows} />
          </main>
          <footer className="pm-status">
            <span>
              Source: {POSITION_API_SOURCE === 'mock' ? 'demo data' : 'database'} · {apiCallCount}{' '}
              {apiCallCount === 1 ? 'request' : 'requests'} this session
            </span>
            <span>
              {formatQuantity(data.stats.uniqueRecordCount)} raw records → {formatQuantity(data.stats.detailRowCount)} detail rows →{' '}
              {formatQuantity(data.stats.mainRowCount)} positions
            </span>
            {data.stats.duplicatesDropped > 0 && (
              <span>
                {data.stats.duplicatesDropped} duplicate {data.stats.duplicatesDropped === 1 ? 'record' : 'records'} ignored
              </span>
            )}
            {data.warnings.length > 0 && (
              <span className="pm-status__warning" title={data.warnings.slice(0, 8).map((w) => w.message).join('\n')}>
                {data.warnings.length} data-consistency {data.warnings.length === 1 ? 'warning' : 'warnings'}
              </span>
            )}
            <span>Grouped in {processingMs.toFixed(1)} ms</span>
          </footer>
        </>
      )}
    </div>
  );
}

function SummaryStrip({ data }: { data: ProcessedPositionData }) {
  const summary = useMemo(() => {
    const violations = data.rows.filter((row) => row.ViolationFlag);
    return {
      positions: data.rows.length,
      clients: new Set(data.rows.map((row) => row.ClientID)).size,
      violations: violations.length,
      violationQty: sumDecimal(violations.map((row) => row.ViolationQty)),
      penalty: sumDecimal(violations.map((row) => row.PENALTY)),
    };
  }, [data]);

  return (
    <dl className="pm-summary">
      <div>
        <dt>Positions</dt>
        <dd>{formatQuantity(summary.positions)}</dd>
        <span>{formatQuantity(summary.clients)} clients</span>
      </div>
      <div className={summary.violations > 0 ? 'is-alert' : undefined}>
        <dt>In violation</dt>
        <dd>{formatQuantity(summary.violations)}</dd>
        <span>{formatQuantity(summary.positions - summary.violations)} within limit</span>
      </div>
      <div>
        <dt>Total violation qty</dt>
        <dd>{formatQuantity(summary.violationQty)}</dd>
        <span>across flagged positions</span>
      </div>
      <div>
        <dt>Total penalty</dt>
        <dd>{formatCurrency(summary.penalty)}</dd>
        <span>across flagged positions</span>
      </div>
    </dl>
  );
}

function LoadingState() {
  return (
    <div className="pm-loading" role="status" aria-live="polite">
      <span className="pg-visually-hidden">Loading positions…</span>
      <div className="pm-loading__tiles">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="pm-skeleton pm-skeleton--tile" />
        ))}
      </div>
      <TableSkeleton label="Loading positions…" rows={12} summary={false} />
    </div>
  );
}
