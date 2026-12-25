import { useMemo, useState } from 'react';
import type { ApiRecord } from '../../types/position.types';

interface RawRecordsGridProps {
  records: readonly ApiRecord[];
}

interface RawColumn {
  key: string;
  numeric: boolean;
}

function hasField(record: ApiRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined;
}

/**
 * Columns are the union of every key found on the records, in first-seen
 * order — nothing is hard-coded, so a field the API adds tomorrow shows up
 * here without a code change.
 */
function deriveColumns(records: readonly ApiRecord[]): RawColumn[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    for (const key of Object.keys(record)) {
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
  }
  return keys.map((key) => {
    let sawNumber = false;
    let sawOther = false;
    for (const record of records) {
      const value = record[key];
      if (value === null || value === undefined) continue;
      if (typeof value === 'number') sawNumber = true;
      else sawOther = true;
    }
    return { key, numeric: sawNumber && !sawOther };
  });
}

function RawValue({ record, field }: { record: ApiRecord; field: string }) {
  if (!hasField(record, field)) {
    return (
      <span className="pg-raw-missing" title="Field not present on this record">
        —
      </span>
    );
  }
  const value = record[field];
  if (value === null) return <span className="pg-raw-null">null</span>;
  // Values are shown exactly as received — no rounding, no regrouping.
  if (typeof value === 'object') return <>{JSON.stringify(value)}</>;
  return <>{String(value)}</>;
}

/** Rows rendered at a time; a busy contract can have thousands of trades. */
const RAW_PAGE_SIZE = 200;

/** Level 3 — the untouched API records behind one dealer + contract row. */
export function RawRecordsGrid({ records }: RawRecordsGridProps) {
  const columns = useMemo(() => deriveColumns(records), [records]);
  const [visibleCount, setVisibleCount] = useState(RAW_PAGE_SIZE);
  const visibleRecords = records.length > visibleCount ? records.slice(0, visibleCount) : records;

  return (
    <section className="pg-panel pg-panel--raw" aria-label="Raw API records">
      <div className="pg-scroll pg-scroll--raw" tabIndex={0} role="region" aria-label="Raw API records table">
        <table className="pg-table pg-table--raw">
          <thead>
            <tr>
              <th scope="col" className="pg-th pg-th--index">
                #
              </th>
              {columns.map((column) => (
                <th key={column.key} scope="col" className={column.numeric ? 'pg-th pg-th--numeric' : 'pg-th'}>
                  {column.key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRecords.map((record, index) => (
              <tr key={index} className="pg-row">
                <td className="pg-td pg-td--index">{index + 1}</td>
                {columns.map((column) => (
                  <td key={column.key} className={column.numeric ? 'pg-td pg-td--numeric' : 'pg-td'}>
                    <RawValue record={record} field={column.key} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {records.length > visibleCount && (
        <footer className="pg-panel__footer">
          Showing {visibleCount} of {records.length} records
          <button type="button" className="pg-link-button" onClick={() => setVisibleCount((count) => count + RAW_PAGE_SIZE)}>
            Show {Math.min(RAW_PAGE_SIZE, records.length - visibleCount)} more
          </button>
          <button type="button" className="pg-link-button" onClick={() => setVisibleCount(records.length)}>
            Show all
          </button>
        </footer>
      )}
    </section>
  );
}
