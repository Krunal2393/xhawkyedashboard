import { useMemo } from 'react';
import { profitSummary } from '../../components/report-grid/gridInsights';
import { ReportGrid } from '../../components/report-grid/ReportGrid';
import { useReportData } from '../../hooks/useReportData';
import type { GridColumn } from '../../types/grid.types';
import type { LineRow } from '../../types/report.types';
import { formatQuantity } from '../../utils/gridFormat';
import { toLines } from '../../utils/reportProcessors';
import { ReportShell, column, lineId, money, mtm } from './ReportShell';

/**
 * One row per client (headers as on the SCENARIO sheet). The scenario columns
 * are the fixed ones PROC_scenarioreport returns: 5 % and 10 % up and down,
 * and the worst case across all of its moves.
 */
const COLUMNS: GridColumn<LineRow>[] = [
  column('Dealerid', 'Client ID', 'text', 110),
  column('DealerName', 'Name', 'text', 170),
  column('Branch', 'Branch', 'text', 84),
  mtm('M2M', 'MTM', 132),
  money('MarginUtil', 'Margin Util', 132),
  mtm('MAXLOSS', 'Max Loss', 132),
  mtm('S-10MTM', '10 DOWN', 132),
  mtm('S+10MTM', '10 UP', 132),
  mtm('S-5MTM', '5 DOWN', 132),
  mtm('S+5MTM', '5 UP', 132),
  mtm('FutMTM', 'Futures MTM', 132),
  mtm('OPTMTM', 'Options MTM', 132),
  mtm('MONTHLYMTM', 'Monthly MTM', 132),
  money('T1MarginUtil', 'T1Margin Util', 132),
  column('FAMILY', 'Family', 'text', 84),
  column('ZONE', 'Zone', 'text', 76),
  money('DEPOSIT', 'Deposit', 120, false),
  mtm('INTRAFutMTM', 'Intraday Futures MTM', 168),
  mtm('INTRAOptMTM', 'Intraday Options MTM', 168),
];

const MTM_COLUMN = COLUMNS.find((entry) => entry.id === 'M2M')!;
const summarise = (lines: readonly LineRow[]) =>
  profitSummary(lines, { column: MTM_COLUMN, noun: 'clients', labelOf: (line) => String(line.values.Dealerid ?? '') });

export function ScenarioReport() {
  const report = useReportData('scenario-report');
  const rows = report.response?.rows;
  const lines = useMemo(() => (rows ? toLines(rows, 's') : []), [rows]);

  return (
    <ReportShell
      title="Scenario"
      description="Futures MTM per client if prices move 5 % or 10 % up or down, and the worst case."
      report={report}
      footer={`${formatQuantity(lines.length)} clients`}
    >
      <ReportGrid
        rows={lines}
        columns={COLUMNS}
        getRowId={lineId}
        noun="clients"
        summary={summarise}
        defaultPageSize={50}
        gridId="scenario-report"
        defaultFrozen={2}
      />
    </ReportShell>
  );
}
