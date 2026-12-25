import type { CSSProperties } from 'react';
import './loaders.css';

/** Height (px) and direction of each bar — a small made-up price run. */
const BARS = [
  { height: 22, up: true },
  { height: 34, up: true },
  { height: 20, up: false },
  { height: 44, up: true },
  { height: 30, up: false },
  { height: 56, up: true },
];

interface MarketLoaderProps {
  /** Text under the chart, e.g. "Loading Main Report…". */
  label?: string;
  size?: 'small' | 'normal';
}

/** The app's loader: a 3D bar chart on a grid floor that turns while its bars rise and fall. */
export function MarketLoader({ label, size = 'normal' }: MarketLoaderProps) {
  return (
    <div className={size === 'small' ? 'ml ml--small' : 'ml'} role="status" aria-live="polite">
      <div className="m3d" aria-hidden="true">
        <div className="m3d__stage">
          <span className="m3d__floor" />
          {BARS.map((bar, index) => (
            <span
              key={index}
              className={bar.up ? 'm3d__bar' : 'm3d__bar m3d__bar--down'}
              style={{ '--h': `${bar.height}px`, '--d': `${(index * 0.14).toFixed(2)}s` } as CSSProperties}
            >
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          ))}
        </div>
      </div>
      {label ? <span className="ml__label">{label}</span> : <span className="pg-visually-hidden">Loading…</span>}
    </div>
  );
}
