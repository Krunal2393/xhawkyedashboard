import type { GridColumn } from '../../types/grid.types';
import type { DetailGridRow } from '../../types/position.types';
import { ReportGrid } from '../report-grid/ReportGrid';
import { RawRecordsGrid } from './RawRecordsGrid';

const CLIENT_LEVEL_LABEL = '(client)';

/** Level 2 column definitions — independent from the main grid. */
const DETAIL_COLUMNS: GridColumn<DetailGridRow>[] = [
  // Base positions belong to the client, not to a dealer.
  { id: 'DEALERID', header: 'DEALERID', kind: 'text', width: 124, getValue: (r) => r.DEALERID || CLIENT_LEVEL_LABEL },
  { id: 'SCRIPT', header: 'SCRIPT', kind: 'text', width: 236, getValue: (r) => r.SCRIPT },
  { id: 'IntradayBuyQty', header: 'Intraday Buy Qty', kind: 'quantity', width: 136, getValue: (r) => r.IntradayBuyQty },
  { id: 'IntradaySellQty', header: 'Intraday Sell Qty', kind: 'quantity', width: 136, getValue: (r) => r.IntradaySellQty },
  { id: 'BASE_POS', header: 'BASE_POS', kind: 'quantity', tone: 'signed', width: 108, getValue: (r) => r.BASE_POS },
  { id: 'CF_POSN', header: 'CF_POSN', kind: 'quantity', tone: 'signed', width: 108, getValue: (r) => r.CF_POSN },
  { id: 'LTP', header: 'LTP', kind: 'price', width: 116, getValue: (r) => r.LTP },
  { id: 'SPOT', header: 'SPOT', kind: 'price', width: 116, getValue: (r) => r.SPOT },
  { id: 'SPAN_DELTA', header: 'SPAN DELTA', kind: 'ratio', tone: 'signed', width: 112, getValue: (r) => r.SPAN_DELTA },
  { id: 'FutEqBasePosition', header: 'FutEqBasePosition', kind: 'quantity', tone: 'signed', width: 150, getValue: (r) => r.FutEqBasePosition },
  { id: 'FutEqEODPosition', header: 'FutEqEODPosition', kind: 'quantity', tone: 'signed', width: 150, getValue: (r) => r.FutEqEODPosition },
  { id: 'NewQty', header: 'NewQty', kind: 'quantity', tone: 'signed', width: 104, getValue: (r) => r.NewQty },
  { id: 'NewCurrentFutEqOI', header: 'NewCurrentFutEqOI', kind: 'quantity', width: 156, getValue: (r) => r.NewCurrentFutEqOI },
];

const rowId = (row: DetailGridRow) => row.id;

/** Level 3 — the untouched API records behind one dealer + contract row. */
function renderRawRecords(row: DetailGridRow) {
  return <RawRecordsGrid records={row.rawRecords} />;
}

interface DetailPositionGridProps {
  rows: readonly DetailGridRow[];
  /** Shown in the panel header so the parent stays obvious while scrolling. */
  parentLabel: string;
}

/** Level 2 — dealer + script rows of one client + symbol. */
export function DetailPositionGrid({ rows, parentLabel }: DetailPositionGridProps) {
  return (
    <ReportGrid
      rows={rows}
      columns={DETAIL_COLUMNS}
      getRowId={rowId}
      noun="rows"
      renderDetail={renderRawRecords}
      nested={{ title: 'Dealer / script detail', meta: parentLabel }}
    />
  );
}
