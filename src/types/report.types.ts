/** Reports that are served as plain procedure lines (everything except the ban screen). */
export type ReportName = 'main-report' | 'position-report' | 'scenario-report' | 'underlying-report' | 'delta-position';

export type ReportValue = string | number | null;

/** One line exactly as the stored procedure returned it. */
export type ReportRow = Record<string, ReportValue>;

export interface ReportResponse {
  generatedAt: string;
  /** Plain-language warnings about reference data the database does not have yet. */
  notes: string[];
  rows: ReportRow[];
}

/** A procedure line with a stable id for React keys and expansion state. */
export interface LineRow {
  id: string;
  values: ReportRow;
}

/** Main report, level 1: one client with the contract lines underneath. */
export interface MainClientRow extends LineRow {
  lines: LineRow[];
}

/** Underlying report, level 2: one client inside an underlying. */
export interface UnderlyingClientRow extends LineRow {
  lines: LineRow[];
}

/** Underlying report, level 1. */
export interface UnderlyingRow extends LineRow {
  clients: UnderlyingClientRow[];
}

/** Delta positions: a group at any level (branch, UCC, underlying) of the chosen hierarchy. */
export interface DeltaGroupRow extends LineRow {
  /** Next level down; empty on the last grouping level. */
  children: DeltaGroupRow[];
  /** The contract lines under this group (all of them, at every level). */
  lines: LineRow[];
}
