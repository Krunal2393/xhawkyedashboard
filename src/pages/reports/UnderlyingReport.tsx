import { useMemo } from 'react';
import { profitSummary } from '../../components/report-grid/gridInsights';
import { ReportGrid } from '../../components/report-grid/ReportGrid';
import { useReportData } from '../../hooks/useReportData';
import type { GridColumn } from '../../types/grid.types';
import type { LineRow, UnderlyingClientRow, UnderlyingRow } from '../../types/report.types';
import { formatQuantity } from '../../utils/gridFormat';
import { buildUnderlyingReport } from '../../utils/reportProcessors';
import { ReportShell, column, expiryColumn, lineId, money, mtm, quantity } from './ReportShell';

/** Figures shared by all three levels (headers as on the UNDERLYING sheet). */
function figureColumns<Row extends LineRow>(): GridColumn<Row>[] {
  return [
    money<Row>('Net Fut EQ OI', 'Net Fut Eq OI', 148),
    mtm<Row>('MTM', 'MTM', 132),
    column<Row>('SPOTpRICE', 'Spot Price', 'price', 112),
    money<Row>('MARGINUTIL', 'Margin Util', 120),
    quantity<Row>('Gross FUT QTY', 'Gross Fut Qty', 124),
    quantity<Row>('Gross CE QTY', 'Gross CE Qty', 124),
    quantity<Row>('Gross PE QTY', 'Gross PE Qty', 124),
    money<Row>('Long Delta Adju Posn', 'Long Delta Adju Pos', 168),
    money<Row>('Short Delta Adju Posn', 'Short Delta Adju Pos', 168),
    money<Row>('Long Fut Option', 'Long Fut Position', 152),
    mtm<Row>('MonthlyM2M', 'Monthly MTM', 128),
    mtm<Row>('FUTUREMTM', 'Futures MTM', 128),
    mtm<Row>('OPTMTM', 'Options MTM', 128),
    money<Row>('FOMARGINUTIL', 'FO Margin Util', 132),
    money<Row>('TOTAL POS EXPO FUT', 'Total Pos Expo FUT', 156),
    money<Row>('TOTAL POS EXPO OPT', 'Total Pos Expo OPT', 156),
    mtm<Row>('IntraFUTMTM', 'Intraday Futures MTM', 168),
    mtm<Row>('IntradDayOptMTM', 'Intraday Options MTM', 168),
  ];
}

/** Level 1 — one row per underlying. */
const UNDERLYING_COLUMNS: GridColumn<UnderlyingRow>[] = [
  column<UnderlyingRow>('SCRIPCODENSE', 'Underlying', 'text', 130),
  column<UnderlyingRow>('ClientCount', 'Clients', 'quantity', 84),
  ...figureColumns<UnderlyingRow>(),
];

/** Level 2 — one row per client inside the underlying. */
const CLIENT_COLUMNS: GridColumn<UnderlyingClientRow>[] = [
  column<UnderlyingClientRow>('ClientCode', 'Client ID', 'text', 120),
  ...figureColumns<UnderlyingClientRow>(),
];

/** Level 3 — the contract lines, exactly as PROC_Underlyingreport returns them. */
const LINE_COLUMNS: GridColumn<LineRow>[] = [
  column('Series', 'Type', 'text', 72),
  expiryColumn('Expiry'),
  column('StrikePrice', 'Strike Price', 'price', 112),
  column('Delta', 'Delta', 'ratio', 84, { tone: 'signed' }),
  ...figureColumns<LineRow>(),
];

const MTM_COLUMN = UNDERLYING_COLUMNS.find((entry) => entry.id === 'MTM')!;
const summarise = (underlyings: readonly UnderlyingRow[]) =>
  profitSummary(underlyings, { column: MTM_COLUMN, noun: 'underlyings', labelOf: (row) => String(row.values.SCRIPCODENSE ?? '') });

function renderLines(client: UnderlyingClientRow) {
  return (
    <ReportGrid
      rows={client.lines}
      columns={LINE_COLUMNS}
      getRowId={lineId}
      noun="contracts"
      nested={{ title: 'Contracts', meta: `${client.values.SCRIPCODENSE} · ${client.values.ClientCode}` }}
    />
  );
}

function renderClients(underlying: UnderlyingRow) {
  return (
    <ReportGrid
      rows={underlying.clients}
      columns={CLIENT_COLUMNS}
      getRowId={lineId}
      noun="clients"
      renderDetail={renderLines}
      nested={{ title: 'Clients', meta: String(underlying.values.SCRIPCODENSE) }}
    />
  );
}

export function UnderlyingReport() {
  const report = useReportData('underlying-report');
  const rows = report.response?.rows;
  const underlyings = useMemo(() => (rows ? buildUnderlyingReport(rows) : []), [rows]);

  return (
    <ReportShell
      title="Underlying"
      description="Index positions by underlying, then client, then contract."
      report={report}
      footer={`${formatQuantity(rows?.length ?? 0)} procedure lines → ${formatQuantity(underlyings.length)} underlyings`}
    >
      <ReportGrid
        rows={underlyings}
        columns={UNDERLYING_COLUMNS}
        getRowId={lineId}
        noun="underlyings"
        renderDetail={renderClients}
        summary={summarise}
        gridId="underlying-report"
        defaultFrozen={1}
      />
    </ReportShell>
  );
}
