import { useMemo } from 'react';
import { profitSummary } from '../../components/report-grid/gridInsights';
import { ReportGrid } from '../../components/report-grid/ReportGrid';
import { useReportData } from '../../hooks/useReportData';
import type { GridColumn } from '../../types/grid.types';
import type { LineRow, MainClientRow } from '../../types/report.types';
import { formatQuantity } from '../../utils/gridFormat';
import { buildMainReport } from '../../utils/reportProcessors';
import { ReportShell, column, expiryColumn, lineId, money, mtm } from './ReportShell';

/** Level 1 — one row per client (headers as on the MAIN REPORT sheet). */
const CLIENT_COLUMNS: GridColumn<MainClientRow>[] = [
  // The client id opens the same client on All Positions.
  {
    ...column<MainClientRow>('CLIENTID', 'Client ID', 'text', 110),
    getHref: (client) => `#/positions?username=${encodeURIComponent(String(client.values.CLIENTID ?? ''))}`,
  },
  column('Branch', 'Branch', 'text', 88),
  column('Name', 'Name', 'text', 150),
  money('FOPayInPayOut', 'FO Pay In Pay Out', 148),
  mtm('TOTALPNL', 'Total PNL', 124),
  mtm('MONTHLYMTM', 'Monthly MTM', 128),
  mtm('MTM', 'MTM', 132),
  money('EQPayInPayOut', 'Eq Pay In Pay Out', 148),
  money('FOMarginUtil', 'FO Margin Util', 132),
  money('Test_TotalPeakMargin', 'test_TotalPeakMargin', 160),
  money('PeakMargin', 'Peak Margin', 124),
  money('Ledger', 'Ledger', 124),
  money('MarginAvailable', 'Margin Available', 140),
  money('T1_MarginUtil', 'T1Margin Util', 128),
  money('NSEFONetPremium', 'NSEFO Day Net Premium', 176),
  money('BSEFONetPremium', 'BSEFO Day Net Premium', 176),
  mtm('MONTHLYMTM_NEW', 'Monthly MTM new', 144),
  money('DayPremium', 'Day Premium', 128),
];

/** Level 2 — the contract lines of one client, exactly as Proc_MainReport returns them. */
const LINE_COLUMNS: GridColumn<LineRow>[] = [
  column('scripcodense', 'Scrip', 'text', 130),
  column('SERIES', 'Series', 'text', 76),
  expiryColumn('EXPIRY'),
  column('StrikePrice', 'Strike Price', 'price', 112),
  column('Branch', 'Branch', 'text', 84),
  money('FOPayInPayOut', 'FO Pay In Pay Out', 148),
  mtm('TOTALPNL', 'Total PNL', 120),
  mtm('MONTHLYMTM', 'Monthly MTM', 124),
  mtm('MTM', 'MTM', 128),
  money('EQPayInPayOut', 'Eq Pay In Pay Out', 148),
  money('NSEFONetPremium', 'NSEFO Day Net Premium', 176),
  money('BSEFONetPremium', 'BSEFO Day Net Premium', 176),
  money('DayPremium', 'Day Premium', 124),
];

const MTM_COLUMN = CLIENT_COLUMNS.find((entry) => entry.id === 'MTM')!;
const summarise = (clients: readonly MainClientRow[]) =>
  profitSummary(clients, { column: MTM_COLUMN, noun: 'clients', labelOf: (client) => String(client.values.CLIENTID ?? '') });

function renderClientLines(client: MainClientRow) {
  return (
    <ReportGrid
      rows={client.lines}
      columns={LINE_COLUMNS}
      getRowId={lineId}
      noun="contract lines"
      nested={{ title: 'Contract lines', meta: String(client.values.CLIENTID) }}
    />
  );
}

export function MainReport() {
  const report = useReportData('main-report');
  const rows = report.response?.rows;
  const clients = useMemo(() => (rows ? buildMainReport(rows) : []), [rows]);

  return (
    <ReportShell
      title="Main Report"
      description="MTM, premium, margin and ledger by client, with the contract lines underneath."
      report={report}
      footer={`${formatQuantity(rows?.length ?? 0)} procedure lines → ${formatQuantity(clients.length)} clients`}
    >
      <ReportGrid
        rows={clients}
        columns={CLIENT_COLUMNS}
        getRowId={lineId}
        noun="clients"
        renderDetail={renderClientLines}
        defaultPageSize={50}
        summary={summarise}
        gridId="main-report"
        defaultFrozen={2}
      />
    </ReportShell>
  );
}
