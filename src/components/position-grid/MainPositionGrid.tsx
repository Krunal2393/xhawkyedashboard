import type { GridColumn } from '../../types/grid.types';
import type { MainGridRow } from '../../types/position.types';
import { ReportGrid } from '../report-grid/ReportGrid';
import { DetailPositionGrid } from './DetailPositionGrid';

/** Level 1 column definitions, in the order the business specified. */
const MAIN_COLUMNS: GridColumn<MainGridRow>[] = [
  { id: 'ClientID', header: 'ClientID', kind: 'text', width: 104, getValue: (r) => r.ClientID },
  { id: 'Symbol', header: 'Symbol', kind: 'text', width: 112, getValue: (r) => r.Symbol },
  { id: 'NAME', header: 'NAME', kind: 'text', width: 150, getValue: (r) => r.NAME },
  { id: 'FutEqBasePosition', header: 'FutEqBasePosition', kind: 'quantity', tone: 'signed', width: 134, getValue: (r) => r.FutEqBasePosition },
  { id: 'Zone', header: 'Zone', kind: 'text', width: 72, getValue: (r) => r.Zone },
  { id: 'FutEqEODPosition', header: 'FutEqEODPosition', kind: 'quantity', tone: 'signed', width: 134, getValue: (r) => r.FutEqEODPosition },
  { id: 'BranchId', header: 'BranchId', kind: 'text', width: 88, getValue: (r) => r.BranchId },
  { id: 'ViolationFlag', header: 'ViolationFlag', kind: 'flag', width: 116, getValue: (r) => r.ViolationFlag },
  { id: 'FAMILY', header: 'FAMILY', kind: 'text', width: 120, getValue: (r) => r.FAMILY },
  { id: 'ViolationQty', header: 'ViolationQty', kind: 'quantity', tone: 'alert', total: true, width: 104, getValue: (r) => r.ViolationQty },
  { id: 'Product', header: 'Product', kind: 'text', width: 104, getValue: (r) => r.Product },
  { id: 'PENALTY', header: 'PENALTY', kind: 'currency', tone: 'alert', total: true, width: 124, getValue: (r) => r.PENALTY },
];

const rowId = (row: MainGridRow) => row.id;
const rowClass = (row: MainGridRow) => (row.ViolationFlag ? 'is-violation' : undefined);

/** Level 2 is mounted lazily, from data already in memory — no request is made. */
function renderDetail(row: MainGridRow) {
  return <DetailPositionGrid rows={row.details} parentLabel={`${row.ClientID} · ${row.Symbol}`} />;
}

interface MainPositionGridProps {
  rows: readonly MainGridRow[];
}

/**
 * Level 1 — one row per client + symbol. It is the shared report grid, so it
 * has the same grouping, column layout, saved views, highlight and export as
 * the other screens.
 */
export function MainPositionGrid({ rows }: MainPositionGridProps) {
  return (
    <ReportGrid
      rows={rows}
      columns={MAIN_COLUMNS}
      getRowId={rowId}
      noun="positions"
      renderDetail={renderDetail}
      getRowClass={rowClass}
      gridId="ban-report"
      defaultFrozen={2}
    />
  );
}
