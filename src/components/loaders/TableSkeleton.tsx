import { MarketLoader } from './MarketLoader';
import './loaders.css';

/** Bar widths (%) reused down the rows so the placeholder looks like real, uneven data. */
const WIDTHS = [72, 54, 86, 60, 78, 48, 66, 90, 58, 74];

interface TableSkeletonProps {
  /** Shown under the market loader, e.g. "Loading Main Report…". */
  label: string;
  rows?: number;
  columns?: number;
  /** Draw the summary strip placeholder above the toolbar. */
  summary?: boolean;
}

/**
 * Placeholder in the shape of a report grid (summary, toolbar, header, rows)
 * with a shimmer, shown while the first load of a screen is running. The page
 * keeps its layout, so nothing jumps when the data arrives.
 */
export function TableSkeleton({ label, rows = 16, columns = 9, summary = true }: TableSkeletonProps) {
  return (
    <div className="sk" role="status" aria-live="polite" aria-label={label}>
      {summary && (
        <div className="sk__summary" aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index}>
              <span className="sk__bar" style={{ width: '38%' }} />
              <span className="sk__bar sk__bar--big" style={{ width: `${WIDTHS[index]}%` }} />
            </div>
          ))}
        </div>
      )}
      <div className="sk__toolbar" aria-hidden="true">
        <span className="sk__bar sk__bar--pill" style={{ width: 300 }} />
        <span className="sk__bar sk__bar--pill" style={{ width: 96 }} />
        <span className="sk__bar sk__bar--pill" style={{ width: 110 }} />
        <span className="sk__bar sk__bar--pill" style={{ width: 84, marginLeft: 'auto' }} />
        <span className="sk__bar sk__bar--pill" style={{ width: 96 }} />
      </div>
      <div className="sk__row sk__row--head" aria-hidden="true">
        {Array.from({ length: columns }, (_, column) => (
          <span key={column} className={column < 2 ? 'sk__cell' : 'sk__cell sk__cell--number'}>
            <span className="sk__bar" style={{ width: '56%' }} />
          </span>
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="sk__row" aria-hidden="true">
          {Array.from({ length: columns }, (_, column) => (
            <span key={column} className={column < 2 ? 'sk__cell' : 'sk__cell sk__cell--number'}>
              <span className="sk__bar" style={{ width: `${WIDTHS[(row * 3 + column * 7) % WIDTHS.length]}%` }} />
            </span>
          ))}
        </div>
      ))}
      <div className="sk__center">
        <div className="sk__card">
          <MarketLoader label={label} />
        </div>
      </div>
    </div>
  );
}

/** Thin moving bar shown while data that is already on screen is being refreshed. */
export function TopProgress({ active }: { active: boolean }) {
  return <div className={active ? 'tp is-active' : 'tp'} role={active ? 'progressbar' : undefined} aria-label={active ? 'Refreshing data' : undefined} />;
}
