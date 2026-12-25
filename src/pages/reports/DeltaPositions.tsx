import { useMemo, useState } from 'react';
import { ReportGrid } from '../../components/report-grid/ReportGrid';
import { useReportData } from '../../hooks/useReportData';
import type { GridColumn } from '../../types/grid.types';
import type { DeltaGroupRow, LineRow } from '../../types/report.types';
import { formatQuantity } from '../../utils/gridFormat';
import { buildDeltaTree, toDeltaLines } from '../../utils/reportProcessors';
import { ReportShell, column, expiryColumn, lineId, quantity } from './ReportShell';

/**
 * Sheet1 of the requirements workbook: option and futures positions with
 * their delta value, in the two hierarchies drawn there.
 */
type ViewId = 'branch' | 'underlying';

const KEY_HEADERS: Record<string, string> = { BranchId: 'Branch ID', UCC: 'UCC', Underlying: 'Underlying' };

/** NetQty, DeltaVal and the futures / call / put split — the same on every level. */
function figureColumns<Row extends LineRow>(): GridColumn<Row>[] {
  return [
    quantity<Row>('NetQty', 'NetQty', 120),
    column<Row>('DeltaVal', 'DeltaVal', 'ratio', 136, { tone: 'signed', total: true }),
    quantity<Row>('NetFO', 'NetFO', 120),
    quantity<Row>('NetCall', 'NetCall', 120),
    quantity<Row>('NetPut', 'NetPut', 120),
  ];
}

function groupColumns(key: string): GridColumn<DeltaGroupRow>[] {
  return [
    column<DeltaGroupRow>(key, KEY_HEADERS[key], 'text', 150),
    column<DeltaGroupRow>('Contracts', 'Contracts', 'quantity', 100, { total: true }),
    ...figureColumns<DeltaGroupRow>(),
  ];
}

/** Last level — one row per contract. */
const CONTRACT_COLUMNS: GridColumn<LineRow>[] = [
  column('ContractType', 'CE / PE / F', 'text', 96),
  expiryColumn('Expiry'),
  column('StrikePrice', 'Sprice', 'price', 112),
  quantity('NetQty', 'NetQty', 120),
  column('Delta', 'Delta', 'ratio', 88, { tone: 'signed' }),
  column('DeltaVal', 'DeltaVal', 'ratio', 136, { tone: 'signed', total: true }),
  quantity('NetFO', 'NetFO', 120),
  quantity('NetCall', 'NetCall', 120),
  quantity('NetPut', 'NetPut', 120),
];

interface View {
  id: ViewId;
  label: string;
  keys: string[];
  noun: string;
  columns: GridColumn<DeltaGroupRow>[];
  renderDetail: (group: DeltaGroupRow) => React.ReactNode;
}

const NOUNS: Record<string, string> = { BranchId: 'branches', UCC: 'clients', Underlying: 'underlyings' };

/** Builds the column sets and the nested renderers of one hierarchy. */
function makeView(id: ViewId, label: string, keys: string[]): View {
  const columns = keys.map(groupColumns);
  // renderers[i] draws what is under a row of level i.
  const renderers: ((group: DeltaGroupRow) => React.ReactNode)[] = [];
  keys.forEach((key, level) => {
    const isLast = level === keys.length - 1;
    renderers[level] = (group) => {
      const meta = String(group.values[key]);
      if (isLast) {
        return (
          <ReportGrid
            rows={group.lines}
            columns={CONTRACT_COLUMNS}
            getRowId={lineId}
            noun="contracts"
            nested={{ title: 'Contracts', meta }}
          />
        );
      }
      const nextKey = keys[level + 1];
      return (
        <ReportGrid
          rows={group.children}
          columns={columns[level + 1]}
          getRowId={lineId}
          noun={NOUNS[nextKey]}
          renderDetail={renderers[level + 1]}
          nested={{ title: KEY_HEADERS[nextKey], meta }}
        />
      );
    };
  });
  return { id, label, keys, noun: NOUNS[keys[0]], columns: columns[0], renderDetail: renderers[0] };
}

const VIEWS: View[] = [
  makeView('branch', 'Branch → UCC → Underlying → Contract', ['BranchId', 'UCC', 'Underlying']),
  makeView('underlying', 'Underlying → Client → Contract', ['Underlying', 'UCC']),
];

export function DeltaPositions() {
  const report = useReportData('delta-position');
  const [viewId, setViewId] = useState<ViewId>('branch');
  const view = VIEWS.find((entry) => entry.id === viewId)!;

  const rows = report.response?.rows;
  const lines = useMemo(() => (rows ? toDeltaLines(rows) : []), [rows]);
  const groups = useMemo(() => buildDeltaTree(lines, view.keys), [lines, view]);
  const withoutDelta = useMemo(() => lines.filter((line) => line.values.Delta === null).length, [lines]);

  return (
    <ReportShell
      title="Delta Positions"
      description="Net quantity and delta value (NetQty × Delta) of futures, calls and puts."
      report={report}
      footer={
        `${formatQuantity(lines.length)} contracts → ${formatQuantity(groups.length)} ${view.noun}` +
        (withoutDelta > 0 ? ` · ${formatQuantity(withoutDelta)} options have no SPAN delta and add nothing to DeltaVal` : '')
      }
    >
      <div className="rg-stack">
        <div className="pg-segmented rg-view-switch" role="group" aria-label="Grouping">
          {VIEWS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={entry.id === viewId ? 'is-selected' : undefined}
              aria-pressed={entry.id === viewId}
              onClick={() => setViewId(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <ReportGrid
          key={view.id}
          rows={groups}
          columns={view.columns}
          getRowId={lineId}
          noun={view.noun}
          renderDetail={view.renderDetail}
          defaultPageSize={50}
          gridId={`delta-position-${view.id}`}
          defaultFrozen={1}
        />
      </div>
    </ReportShell>
  );
}
