/**
 * One record of the MWPL ban feed (GET /api/mwpl-ban-report), exactly as the
 * API returns it. A record is either a base position (RecordSource 'BASE',
 * from MWPLBASEPOS02) or a trade / position row (RecordSource 'TRADE', from
 * ClientPositionDaily).
 *
 * The index signature is deliberate: each source carries its own extra
 * columns, and the Level 3 grid must show every one of them.
 */
export interface ApiRecord {
  /** Unique per source row, e.g. "B32" or "T10457". Used to drop repeats. */
  RecordId: string;
  RecordSource: string;

  ClientID: string;
  Symbol: string;
  NAME: string;
  /** Dealer who did the trade. null on base positions, which belong to the client. */
  DEALERID: string | null;
  SCRIPT: string;
  Zone: string;
  BranchId: string;
  Product: string;
  FAMILY?: string | null;

  /** Position when the scrip entered the ban. 0 on trade rows. */
  BaseQty: number;
  IntradayBuyQty: number;
  IntradaySellQty: number;
  /** Contribution to the current position: opening quantity + signed trade quantity. 0 on base rows. */
  PositionQty: number;

  /** Last rate of the contract. null when the price master has none. */
  LTP: number | null;
  /** Last rate of the underlying cash scrip. null when the price master has none. */
  SPOT: number | null;
  SPAN_DELTA: number;

  [additionalField: string]: unknown;
}

/** Level 2 — one row per dealer + contract inside a Level 1 group. */
export interface DetailGridRow {
  id: string;
  /** Empty for the client's own base position (no dealer). */
  DEALERID: string;
  SCRIPT: string;
  IntradayBuyQty: number;
  IntradaySellQty: number;
  BASE_POS: number;
  CF_POSN: number;
  LTP: number | null;
  SPOT: number | null;
  SPAN_DELTA: number;
  FutEqBasePosition: number;
  FutEqEODPosition: number;
  NewQty: number;
  /** No source column exists for this yet; shown as empty. */
  NewCurrentFutEqOI: number | null;

  /** Level 3 — the untouched API objects (same references, never copied). */
  rawRecords: ApiRecord[];
}

/** Level 1 — one row per client + scrip. */
export interface MainGridRow {
  id: string;
  ClientID: string;
  Symbol: string;
  NAME: string;
  FutEqBasePosition: number;
  Zone: string;
  FutEqEODPosition: number;
  BranchId: string;
  ViolationFlag: boolean;
  FAMILY: string;
  ViolationQty: number;
  Product: string;
  PENALTY: number;
  /** Spot used for the penalty. Not a grid column. */
  SPOT: number | null;

  details: DetailGridRow[];
}

/** Raised when a field that should be identical across a group is not. */
export interface DataQualityWarning {
  level: 'main' | 'detail';
  groupId: string;
  field: string;
  message: string;
}

export interface ProcessingStats {
  /** Records received from the API. */
  receivedRecordCount: number;
  /** Records kept after de-duplication (= total Level 3 rows). */
  uniqueRecordCount: number;
  duplicatesDropped: number;
  invalidRecordsSkipped: number;
  mainRowCount: number;
  detailRowCount: number;
}

export interface ProcessedPositionData {
  rows: MainGridRow[];
  stats: ProcessingStats;
  warnings: DataQualityWarning[];
}
