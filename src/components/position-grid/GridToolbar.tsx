import type { GridFilters, ViolationFilter } from '../../types/grid.types';

export const DEFAULT_FILTERS: GridFilters = {
  search: '',
  violation: 'all',
  zone: '',
  product: '',
  branch: '',
};

export function hasActiveFilters(filters: GridFilters): boolean {
  return (
    filters.search.trim() !== '' ||
    filters.violation !== 'all' ||
    filters.zone !== '' ||
    filters.product !== '' ||
    filters.branch !== ''
  );
}

export interface FilterOptions {
  zones: string[];
  products: string[];
  branches: string[];
}

interface GridToolbarProps {
  filters: GridFilters;
  options: FilterOptions;
  violationCount: number;
  totalCount: number;
  matchCount: number;
  expandedCount: number;
  /** Number of columns with an active column filter. */
  columnFilterCount: number;
  onChange: (patch: Partial<GridFilters>) => void;
  onReset: () => void;
  onExpandPage: () => void;
  onCollapseAll: () => void;
}

export function GridToolbar({
  filters,
  options,
  violationCount,
  totalCount,
  matchCount,
  expandedCount,
  columnFilterCount,
  onChange,
  onReset,
  onExpandPage,
  onCollapseAll,
}: GridToolbarProps) {
  const segments: { value: ViolationFilter; label: string; count: number }[] = [
    { value: 'all', label: 'All', count: totalCount },
    { value: 'violation', label: 'Violations', count: violationCount },
    { value: 'clean', label: 'Within limit', count: totalCount - violationCount },
  ];

  return (
    <div className="pg-toolbar">
      <label className="pg-search">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="m9.5 9.5 3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span className="pg-visually-hidden">Search positions</span>
        <input
          type="search"
          value={filters.search}
          placeholder="Search client, name, symbol, family…"
          onChange={(event) => onChange({ search: event.target.value })}
        />
      </label>

      <div className="pg-segmented" role="group" aria-label="Violation status">
        {segments.map((segment) => (
          <button
            key={segment.value}
            type="button"
            className={filters.violation === segment.value ? 'is-selected' : undefined}
            aria-pressed={filters.violation === segment.value}
            onClick={() => onChange({ violation: segment.value })}
          >
            {segment.label}
            <span className="pg-segmented__count">{segment.count}</span>
          </button>
        ))}
      </div>

      <FilterSelect label="Zone" value={filters.zone} options={options.zones} onChange={(zone) => onChange({ zone })} />
      <FilterSelect label="Branch" value={filters.branch} options={options.branches} onChange={(branch) => onChange({ branch })} />
      <FilterSelect label="Product" value={filters.product} options={options.products} onChange={(product) => onChange({ product })} />

      {(hasActiveFilters(filters) || columnFilterCount > 0) && (
        <button type="button" className="pg-button pg-button--ghost" onClick={onReset}>
          Clear filters
          {columnFilterCount > 0 && ` · ${columnFilterCount} column${columnFilterCount === 1 ? '' : 's'}`}
        </button>
      )}

      <div className="pg-toolbar__end">
        <span className="pg-toolbar__count" aria-live="polite">
          {matchCount === totalCount ? `${totalCount} positions` : `${matchCount} of ${totalCount} positions`}
        </span>
        <button type="button" className="pg-button" onClick={onExpandPage}>
          Expand page
        </button>
        <button type="button" className="pg-button" onClick={onCollapseAll} disabled={expandedCount === 0}>
          Collapse all
        </button>
      </div>
    </div>
  );
}

interface FilterSelectProps {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}

function FilterSelect({ label, value, options, onChange }: FilterSelectProps) {
  return (
    <label className={value ? 'pg-select is-active' : 'pg-select'}>
      <span className="pg-select__label">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}
