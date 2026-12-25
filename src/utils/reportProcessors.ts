/**
 * Roll-ups for the report screens. The stored procedures return contract-level
 * lines; the screens show them grouped (client, or underlying → client).
 *
 * Nothing here invents a figure: a parent value is either the SUM of its
 * lines, or — for values the procedure repeats on every line of the same
 * client (margin, ledger) — that one repeated value.
 */
import type { DeltaGroupRow, LineRow, MainClientRow, ReportRow, ReportValue, UnderlyingClientRow, UnderlyingRow } from '../types/report.types';
import { futuresEquivalent, sumDecimal } from './positionCalculations';

const text = (value: ReportValue | undefined): string => (value === null || value === undefined ? '' : String(value));

function isNumber(value: ReportValue | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Formula: Σ column over the lines. Blank and non-numeric values count as 0. */
export function sumColumn(lines: readonly LineRow[], column: string): number {
  return sumDecimal(lines.map((line) => (isNumber(line.values[column]) ? line.values[column] : 0)));
}

/** The largest numeric value of a column, or null when no line has one. */
export function maxColumn(lines: readonly LineRow[], column: string): number | null {
  let max: number | null = null;
  for (const line of lines) {
    const value = line.values[column];
    if (isNumber(value) && (max === null || value > max)) max = value;
  }
  return max;
}

export function toLines(rows: readonly ReportRow[], prefix: string): LineRow[] {
  return rows.map((values, index) => ({ id: `${prefix}${index}`, values }));
}

function groupBy(lines: readonly LineRow[], column: string): Map<string, LineRow[]> {
  const groups = new Map<string, LineRow[]>();
  for (const line of lines) {
    const key = text(line.values[column]);
    const group = groups.get(key);
    if (group) group.push(line);
    else groups.set(key, [line]);
  }
  return groups;
}

// --- Main report -----------------------------------------------------------

/** Summed from the contract lines. */
export const MAIN_SUM_COLUMNS = [
  'FOPayInPayOut',
  'TOTALPNL',
  'MONTHLYMTM',
  'MTM',
  'MONTHLYMTM_NEW',
  'EQPayInPayOut',
  'NSEFONetPremium',
  'BSEFONetPremium',
  'DayPremium',
] as const;

/** One value per client, repeated by the procedure on each of the client's lines. */
export const MAIN_PER_CLIENT_COLUMNS = [
  'FOMarginUtil',
  'Test_TotalPeakMargin',
  'PeakMargin',
  'Ledger',
  'MarginAvailable',
  'T1_MarginUtil',
] as const;

/** Branch the procedure hard-codes on every month-to-date (pledge) line. */
const PLEDGE_BRANCH = 'JVGC';

/**
 * A client's lines can carry two branches: its own, and the constant the
 * procedure puts on pledge lines. The client's own branch wins.
 */
export function pickBranch(lines: readonly LineRow[]): string {
  const branches = new Set(lines.map((line) => text(line.values.Branch)).filter(Boolean));
  if (branches.size > 1) branches.delete(PLEDGE_BRANCH);
  return [...branches].sort()[0] ?? '';
}

/** Main report level 1: one row per CLIENTID. */
export function buildMainReport(rows: readonly ReportRow[]): MainClientRow[] {
  const clients: MainClientRow[] = [];
  for (const [clientId, lines] of groupBy(toLines(rows, 'm'), 'CLIENTID')) {
    const values: ReportRow = {
      CLIENTID: clientId,
      Branch: pickBranch(lines),
      Name: lines.map((line) => text(line.values.Name)).find(Boolean) ?? '',
    };
    for (const column of MAIN_SUM_COLUMNS) values[column] = sumColumn(lines, column);
    for (const column of MAIN_PER_CLIENT_COLUMNS) values[column] = maxColumn(lines, column);
    clients.push({ id: `client:${clientId}`, values, lines });
  }
  return clients;
}

// --- Underlying report -----------------------------------------------------

export const UNDERLYING_SUM_COLUMNS = [
  'Net Fut EQ OI',
  'MTM',
  'Gross FUT QTY',
  'Gross CE QTY',
  'Gross PE QTY',
  'Long Delta Adju Posn',
  'Short Delta Adju Posn',
  'Long Fut Option',
  'MonthlyM2M',
  'FUTUREMTM',
  'OPTMTM',
  'TOTAL POS EXPO OPT',
  'TOTAL POS EXPO FUT',
  'IntradDayOptMTM',
  'IntraFUTMTM',
  'MARGINUTIL',
] as const;

function underlyingValues(lines: readonly LineRow[]): ReportRow {
  const values: ReportRow = {};
  for (const column of UNDERLYING_SUM_COLUMNS) values[column] = sumColumn(lines, column);
  // One spot price per underlying; every line repeats it.
  values.SPOTpRICE = maxColumn(lines, 'SPOTpRICE');
  return values;
}

/**
 * Underlying report: underlying → client → contract lines.
 * FOMARGINUTIL is the margin of one client in one underlying, repeated on each
 * of that client's lines, so it is taken once per client and then summed
 * across the clients of the underlying.
 */
export function buildUnderlyingReport(rows: readonly ReportRow[]): UnderlyingRow[] {
  const underlyings: UnderlyingRow[] = [];
  for (const [underlying, underlyingLines] of groupBy(toLines(rows, 'u'), 'SCRIPCODENSE')) {
    const clients: UnderlyingClientRow[] = [];
    for (const [clientCode, lines] of groupBy(underlyingLines, 'ClientCode')) {
      clients.push({
        id: `underlying:${underlying}|client:${clientCode}`,
        values: {
          ...underlyingValues(lines),
          SCRIPCODENSE: underlying,
          ClientCode: clientCode,
          FOMARGINUTIL: maxColumn(lines, 'FOMARGINUTIL'),
        },
        lines,
      });
    }
    const withMargin = clients.filter((client) => client.values.FOMARGINUTIL !== null);
    underlyings.push({
      id: `underlying:${underlying}`,
      values: {
        ...underlyingValues(underlyingLines),
        SCRIPCODENSE: underlying,
        ClientCount: clients.length,
        FOMARGINUTIL: withMargin.length > 0 ? sumDecimal(withMargin.map((client) => client.values.FOMARGINUTIL)) : null,
      },
      clients,
    });
  }
  return underlyings;
}

// --- Delta positions (Sheet1 of the requirements workbook) -------------------

/** Summed from the contract lines at every level. */
export const DELTA_SUM_COLUMNS = ['NetQty', 'DeltaVal', 'NetFO', 'NetCall', 'NetPut'] as const;

/**
 * Adds the per-contract figures of the sheet to each procedure line:
 *   DeltaVal = NetQty × Delta   (sheet example: 800 × 0.36 = 288)
 *   NetFO / NetCall / NetPut = NetQty when the contract is a future / call / put
 * A contract without a delta has no DeltaVal and adds nothing to its parents.
 */
export function toDeltaLines(rows: readonly ReportRow[]): LineRow[] {
  return rows.map((row, index) => {
    const netQty = isNumber(row.NetQty) ? row.NetQty : 0;
    const series = text(row.Series);
    return {
      id: `d${index}`,
      values: {
        ...row,
        ContractType: series === '' ? 'F' : series,
        DeltaVal: isNumber(row.Delta) ? futuresEquivalent(netQty, row.Delta) : null,
        NetFO: series === '' ? netQty : 0,
        NetCall: series === 'CE' ? netQty : 0,
        NetPut: series === 'PE' ? netQty : 0,
      },
    };
  });
}

/**
 * Groups delta lines by the given columns, outermost first — e.g.
 * ['BranchId', 'UCC', 'Underlying'] or ['Underlying', 'UCC'].
 * Every group is the sum of its lines, so children always add up to the parent.
 */
export function buildDeltaTree(lines: readonly LineRow[], keys: readonly string[], parentId = 'delta'): DeltaGroupRow[] {
  const [key, ...rest] = keys;
  if (!key) return [];
  const groups: DeltaGroupRow[] = [];
  for (const [value, groupLines] of groupBy(lines, key)) {
    const id = `${parentId}|${key}:${value}`;
    const values: ReportRow = { [key]: value, Contracts: groupLines.length };
    for (const column of DELTA_SUM_COLUMNS) values[column] = sumColumn(groupLines, column);
    groups.push({ id, values, lines: groupLines, children: buildDeltaTree(groupLines, rest, id) });
  }
  return groups;
}
