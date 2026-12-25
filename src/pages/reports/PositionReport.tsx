import { useMemo } from 'react';
import { profitSummary } from '../../components/report-grid/gridInsights';
import { ReportGrid } from '../../components/report-grid/ReportGrid';
import { useHashQuery } from '../../hooks/useHashQuery';
import { useReportData } from '../../hooks/useReportData';
import type { GridColumn } from '../../types/grid.types';
import type { LineRow } from '../../types/report.types';
import { formatQuantity } from '../../utils/gridFormat';
import { toLines } from '../../utils/reportProcessors';
import { ReportShell, column, lineId, money, mtm, quantity } from './ReportShell';

/** One row per client + contract (headers as on the ALL INT. POSITIONS sheet). */
const COLUMNS: GridColumn<LineRow>[] = [
  column('username', 'Username', 'text', 110),
  column('Branch', 'Branch', 'text', 84),
  column('SEGMENT', 'Segment', 'text', 96),
  column('UnderLying', 'Underlying', 'text', 124),
  mtm('MTM', 'MTM', 128),
  column('ScripName', 'Scrip Name', 'text', 232),
  quantity('NetPosition', 'Net Position', 120),
  quantity('IntraDayNetPosition', 'Intraday Net Position', 164),
  column('delta', 'Delta', 'ratio', 80, { tone: 'signed' }),
  money('DAY NET PREMIUM', 'Day Net Premium', 140),
  money('NetPrem', 'Net Premium', 128),
  money('DAY PREMIUM', 'Day Premium', 128),
  column('LTP', 'LTP', 'price', 100),
  column('StrikePrice', 'Strike Price', 'price', 112),
  money('TURNOVER', 'Turnover', 140),
  column('ScripCode', 'Token', 'text', 88),
  column('SCRIP_TYPE', 'Scrip Type', 'text', 92),
  column('UnderLying LTP', 'Underlying LTP', 'price', 128),
  column('CLIENTNAME', 'Name', 'text', 150),
  quantity('Net Position CF', 'Net Position CF', 136),
  column('Series', 'Series', 'text', 76),
  column('Instrument Name', 'Instrument Name', 'text', 136),
];

const MTM_COLUMN = COLUMNS.find((entry) => entry.id === 'MTM')!;
const summarise = (lines: readonly LineRow[]) =>
  profitSummary(lines, {
    column: MTM_COLUMN,
    noun: 'positions',
    labelOf: (line) => `${line.values.username ?? ''} · ${line.values.ScripName ?? ''}`,
  });

export function PositionReport() {
  const report = useReportData('position-report');
  const rows = report.response?.rows;
  const lines = useMemo(() => (rows ? toLines(rows, 'p') : []), [rows]);
  // "#/positions?username=JVB01" (the link on Main Report) opens with that client filtered.
  const query = useHashQuery();
  const initialFilters = useMemo(() => {
    const username = new URLSearchParams(query).get('username');
    return username ? { username: [username] } : undefined;
  }, [query]);

  return (
    <ReportShell
      title="All Positions"
      description="Every client position by contract: net and intraday quantity, premium, MTM and turnover."
      report={report}
      footer={`${formatQuantity(lines.length)} positions`}
    >
      <ReportGrid
        key={query}
        rows={lines}
        columns={COLUMNS}
        getRowId={lineId}
        noun="positions"
        initialValueFilters={initialFilters}
        summary={summarise}
        defaultPageSize={50}
        gridId="position-report"
        defaultFrozen={2}
      />
    </ReportShell>
  );
}
