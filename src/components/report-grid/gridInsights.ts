/**
 * Things the grid works out from the rows on screen, on top of the columns:
 * row highlight rules and the summary strip. Pure functions; nothing here is a
 * business formula — only count, sum, smallest and largest of a column.
 */
import type { GridColumn } from '../../types/grid.types';
import { formatCell, formatQuantity, isNumericKind } from '../../utils/gridFormat';
import { sumDecimal } from '../../utils/positionCalculations';

// --- Highlight rules ---------------------------------------------------------

export type HighlightOperator = 'lt' | 'lte' | 'gt' | 'gte';
export type HighlightColor = 'red' | 'amber' | 'green';

export interface HighlightRule {
  columnId: string;
  operator: HighlightOperator;
  value: number;
  color: HighlightColor;
}

export const OPERATOR_LABELS: Record<HighlightOperator, string> = {
  lt: 'is less than',
  lte: 'is at most',
  gt: 'is more than',
  gte: 'is at least',
};

export const HIGHLIGHT_COLORS: HighlightColor[] = ['red', 'amber', 'green'];

function passes(value: number, operator: HighlightOperator, limit: number): boolean {
  switch (operator) {
    case 'lt':
      return value < limit;
    case 'lte':
      return value <= limit;
    case 'gt':
      return value > limit;
    default:
      return value >= limit;
  }
}

/** Columns a rule can be written on. */
export function ruleColumns<Row>(columns: readonly GridColumn<Row>[]): GridColumn<Row>[] {
  return columns.filter((column) => isNumericKind(column.kind));
}

/** The colour of the first rule the row meets, or null. Rules on unknown columns are skipped. */
export function highlightOf<Row>(row: Row, rules: readonly HighlightRule[], columns: readonly GridColumn<Row>[]): HighlightColor | null {
  for (const rule of rules) {
    const column = columns.find((entry) => entry.id === rule.columnId);
    if (!column) continue;
    const value = column.getValue(row);
    if (typeof value === 'number' && Number.isFinite(value) && passes(value, rule.operator, rule.value)) return rule.color;
  }
  return null;
}

// --- Summary strip -----------------------------------------------------------

export interface SummaryCard {
  label: string;
  value: string;
  /** Small text under the value, e.g. which client it belongs to. */
  hint?: string;
  tone?: 'positive' | 'negative';
}

export interface ProfitSummaryOptions<Row> {
  /** The profit / loss column the cards are about. */
  column: GridColumn<Row>;
  /** Plural noun of a row, e.g. "clients". */
  noun: string;
  /** Names a row in the "biggest" cards. */
  labelOf: (row: Row) => string;
}

function toneOf(value: number): SummaryCard['tone'] {
  return value > 0 ? 'positive' : value < 0 ? 'negative' : undefined;
}

/**
 * Cards for a profit / loss column: how many rows, the total, how many rows are
 * in profit and in loss, and the single largest loss and gain.
 */
export function profitSummary<Row>(rows: readonly Row[], { column, noun, labelOf }: ProfitSummaryOptions<Row>): SummaryCard[] {
  let inProfit = 0;
  let inLoss = 0;
  let worst: { row: Row; value: number } | null = null;
  let best: { row: Row; value: number } | null = null;
  const values: number[] = [];

  for (const row of rows) {
    const value = column.getValue(row);
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    values.push(value);
    if (value > 0) inProfit += 1;
    else if (value < 0) inLoss += 1;
    if (value < 0 && (!worst || value < worst.value)) worst = { row, value };
    if (value > 0 && (!best || value > best.value)) best = { row, value };
  }

  const total = sumDecimal(values);
  const title = noun.charAt(0).toUpperCase() + noun.slice(1);
  const format = (value: number) => formatCell(column.kind, value);

  return [
    { label: title, value: formatQuantity(rows.length) },
    { label: `Total ${column.header}`, value: format(total), tone: toneOf(total) },
    { label: 'In profit', value: formatQuantity(inProfit), hint: `${formatQuantity(inLoss)} in loss` },
    worst
      ? { label: 'Biggest loss', value: format(worst.value), hint: labelOf(worst.row), tone: 'negative' }
      : { label: 'Biggest loss', value: '—', hint: `no ${noun} in loss` },
    best
      ? { label: 'Biggest gain', value: format(best.value), hint: labelOf(best.row), tone: 'positive' }
      : { label: 'Biggest gain', value: '—', hint: `no ${noun} in profit` },
  ];
}
