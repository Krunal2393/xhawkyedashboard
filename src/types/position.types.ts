/**
 * One raw record exactly as the single position API returns it.
 *
 * The index signature is deliberate: the API can carry fields this app does not
 * know about yet, and the Level 3 grid must show every one of them.
 */
export interface ApiRecord {
  ClientID: string;
  Symbol: string;
  NAME: string;
  DEALERID: string;
  SCRIPT: string;
  Zone: string;
  BranchId: string;
  FAMILY: string;
  Product: string;

  FutEqBasePosition: number;
  FutEqEODPosition: number;
  IntradayBuyQty: number;
  IntradaySellQty: number;
  BASE_POS: number;
  CF_POSN: number;
  LTP: number;
  SPOT: number;
  SPAN_DELTA: number;
  NewQty: number;
  NewCurrentFutEqOI: number;

  ViolationFlag: boolean;
  ViolationQty: number;
  PENALTY: number;

  TradeDate: string;
  Exchange: string;
  Segment: string;
  OrderId: string;
  TradeId: string;
  TradePrice: number;
  TradeQty: number;

  [additionalField: string]: unknown;
}

/** Level 2 — one row per dealer + script inside a Level 1 group. */
export interface DetailGridRow {
  id: string;
  DEALERID: string;
  SCRIPT: string;
  IntradayBuyQty: number;
  IntradaySellQty: number;
  BASE_POS: number;
  CF_POSN: number;
  LTP: number;
  SPOT: number;
  SPAN_DELTA: number;
  FutEqBasePosition: number;
  FutEqEODPosition: number;
  NewQty: number;
  NewCurrentFutEqOI: number;

  /** Level 3 — the untouched API objects (same references, never copied). */
  rawRecords: ApiRecord[];
}

/** Level 1 — one row per client + symbol. */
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
