/**
 * Turns the single flat API response into the three-level hierarchy:
 *
 *   ApiRecord[]  →  MainGridRow (client + symbol)
 *                     └─ DetailGridRow (dealer + script)
 *                          └─ rawRecords (untouched API objects)
 *
 * No UI code lives here. The function is pure and runs once per API response.
 */
import type {
  ApiRecord,
  DataQualityWarning,
  DetailGridRow,
  MainGridRow,
  ProcessedPositionData,
} from '../types/position.types';
import {
  anyFlagged,
  calculatePenalty,
  calculateViolationFlag,
  calculateViolationQty,
  numberOrZero,
  resolveSnapshot,
  sumDecimal,
  toFiniteNumber,
} from './positionCalculations';

/* ------------------------------ Grouping keys ----------------------------- */

/** Level 1 grouping. Change here if the business key differs. */
export const MAIN_GROUP_KEYS = ['ClientID', 'Symbol'] as const;

/** Level 2 grouping, applied inside each Level 1 group. */
export const DETAIL_GROUP_KEYS = ['DEALERID', 'SCRIPT'] as const;

/** Fields that identify one physical record; used to drop exact repeats. */
export const RECORD_IDENTITY_KEYS = ['Exchange', 'Segment', 'TradeDate', 'TradeId'] as const;

/* ---------------------------- Aggregation rules --------------------------- */

/**
 * How each Level 2 column is derived from the raw records of one
 * dealer + script group.
 *
 *  - 'sum'      the field is a per-record amount; add the records up.
 *  - 'snapshot' the field describes the whole group and is repeated on every
 *               record; read it once. Summing it would multiply the position
 *               by the number of trades.
 */
export const DETAIL_AGGREGATION = {
  IntradayBuyQty: 'sum',
  IntradaySellQty: 'sum',
  NewQty: 'sum',
  BASE_POS: 'snapshot',
  CF_POSN: 'snapshot',
  LTP: 'snapshot',
  SPOT: 'snapshot',
  SPAN_DELTA: 'snapshot',
  FutEqBasePosition: 'snapshot',
  FutEqEODPosition: 'snapshot',
  NewCurrentFutEqOI: 'snapshot',
} as const satisfies Record<string, 'sum' | 'snapshot'>;

/**
 * How each Level 1 column is derived for one client + symbol group.
 *
 *  - 'sumOfDetails' add the already-resolved Level 2 values (one per
 *                   dealer + script), never the raw records.
 *  - 'snapshot'     client / symbol attribute repeated on every record.
 *  - 'rule'         goes through the placeholder in positionCalculations.ts.
 */
export const MAIN_AGGREGATION = {
  FutEqBasePosition: 'sumOfDetails',
  FutEqEODPosition: 'sumOfDetails',
  NAME: 'snapshot',
  Zone: 'snapshot',
  BranchId: 'snapshot',
  FAMILY: 'snapshot',
  Product: 'snapshot',
  ViolationFlag: 'rule',
  ViolationQty: 'rule',
  PENALTY: 'rule',
} as const satisfies Record<string, 'sumOfDetails' | 'snapshot' | 'rule'>;

/* --------------------------------- Helpers -------------------------------- */

const KEY_SEPARATOR = '|';

function keyPart(value: unknown): string {
  if (value === null || value === undefined || value === '') return '∅';
  return String(value).split(KEY_SEPARATOR).join('%7C');
}

/** Deterministic id from the grouping fields, e.g. "MUM10234|NIFTY". */
export function buildGroupId(record: ApiRecord, keys: readonly string[]): string {
  return keys.map((key) => keyPart(record[key])).join(KEY_SEPARATOR);
}

function stableStringify(record: ApiRecord): string {
  return JSON.stringify(
    Object.keys(record)
      .sort()
      .map((key) => [key, record[key]]),
  );
}

/**
 * Identity of a record for de-duplication. Uses the trade identity when the
 * record has a TradeId, otherwise the full content of the record.
 */
export function getRecordIdentity(record: ApiRecord): string {
  const tradeId = record.TradeId;
  if (tradeId !== null && tradeId !== undefined && tradeId !== '') {
    return `T:${buildGroupId(record, RECORD_IDENTITY_KEYS)}`;
  }
  return `C:${stableStringify(record)}`;
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

interface DetailBucket {
  id: string;
  records: ApiRecord[];
}

interface MainBucket {
  id: string;
  records: ApiRecord[];
  details: Map<string, DetailBucket>;
}

function readSnapshot(
  records: readonly ApiRecord[],
  field: string,
  level: DataQualityWarning['level'],
  groupId: string,
  warnings: DataQualityWarning[],
): unknown {
  const values: unknown[] = [];
  for (const record of records) values.push(record[field]);
  const { value, consistent } = resolveSnapshot(values);
  if (!consistent) {
    warnings.push({
      level,
      groupId,
      field,
      message: `${field} differs between records of ${groupId}; the first value was used.`,
    });
  }
  return value;
}

function sumField(records: readonly ApiRecord[], field: string): number {
  const values: unknown[] = [];
  for (const record of records) values.push(record[field]);
  return sumDecimal(values);
}

function buildDetailRow(bucket: DetailBucket, warnings: DataQualityWarning[]): DetailGridRow {
  const { id, records } = bucket;
  const first = records[0];
  const snap = (field: keyof typeof DETAIL_AGGREGATION) =>
    numberOrZero(readSnapshot(records, field, 'detail', id, warnings));

  return {
    id,
    DEALERID: text(first.DEALERID),
    SCRIPT: text(first.SCRIPT),
    IntradayBuyQty: sumField(records, 'IntradayBuyQty'),
    IntradaySellQty: sumField(records, 'IntradaySellQty'),
    BASE_POS: snap('BASE_POS'),
    CF_POSN: snap('CF_POSN'),
    LTP: snap('LTP'),
    SPOT: snap('SPOT'),
    SPAN_DELTA: snap('SPAN_DELTA'),
    FutEqBasePosition: snap('FutEqBasePosition'),
    FutEqEODPosition: snap('FutEqEODPosition'),
    NewQty: sumField(records, 'NewQty'),
    NewCurrentFutEqOI: snap('NewCurrentFutEqOI'),
    rawRecords: records,
  };
}

function buildMainRow(bucket: MainBucket, warnings: DataQualityWarning[]): MainGridRow {
  const { id, records } = bucket;
  const first = records[0];

  const details: DetailGridRow[] = [];
  for (const detailBucket of bucket.details.values()) {
    details.push(buildDetailRow(detailBucket, warnings));
  }

  const snap = (field: string) => readSnapshot(records, field, 'main', id, warnings);

  const FutEqBasePosition = sumDecimal(details.map((d) => d.FutEqBasePosition));
  const FutEqEODPosition = sumDecimal(details.map((d) => d.FutEqEODPosition));

  const ruleInput = {
    futEqBasePosition: FutEqBasePosition,
    futEqEODPosition: FutEqEODPosition,
    apiViolationFlag: anyFlagged(records.map((r) => r.ViolationFlag)),
    apiViolationQty: toFiniteNumber(snap('ViolationQty')),
    apiPenalty: toFiniteNumber(snap('PENALTY')),
  };

  return {
    id,
    ClientID: text(first.ClientID),
    Symbol: text(first.Symbol),
    NAME: text(snap('NAME')),
    FutEqBasePosition,
    Zone: text(snap('Zone')),
    FutEqEODPosition,
    BranchId: text(snap('BranchId')),
    ViolationFlag: calculateViolationFlag(ruleInput),
    FAMILY: text(snap('FAMILY')),
    ViolationQty: calculateViolationQty(ruleInput),
    Product: text(snap('Product')),
    PENALTY: calculatePenalty(ruleInput),
    details,
  };
}

/* ------------------------------- Entry point ------------------------------ */

/**
 * Single pass over the response: de-duplicate, bucket by Level 1 and Level 2
 * keys (first-seen order is kept), then aggregate each bucket once.
 * Cost is linear in the number of records.
 */
export function processPositionData(
  response: readonly ApiRecord[] | null | undefined,
): ProcessedPositionData {
  const input = Array.isArray(response) ? (response as readonly ApiRecord[]) : [];
  const seen = new Set<string>();
  const mainBuckets = new Map<string, MainBucket>();
  let duplicatesDropped = 0;
  let invalidRecordsSkipped = 0;

  for (const record of input) {
    if (record === null || typeof record !== 'object' || Array.isArray(record)) {
      invalidRecordsSkipped += 1;
      continue;
    }

    const identity = getRecordIdentity(record);
    if (seen.has(identity)) {
      duplicatesDropped += 1;
      continue;
    }
    seen.add(identity);

    const mainId = buildGroupId(record, MAIN_GROUP_KEYS);
    let mainBucket = mainBuckets.get(mainId);
    if (!mainBucket) {
      mainBucket = { id: mainId, records: [], details: new Map() };
      mainBuckets.set(mainId, mainBucket);
    }
    mainBucket.records.push(record);

    const detailId = `${mainId}${KEY_SEPARATOR}${buildGroupId(record, DETAIL_GROUP_KEYS)}`;
    let detailBucket = mainBucket.details.get(detailId);
    if (!detailBucket) {
      detailBucket = { id: detailId, records: [] };
      mainBucket.details.set(detailId, detailBucket);
    }
    detailBucket.records.push(record);
  }

  const warnings: DataQualityWarning[] = [];
  const rows: MainGridRow[] = [];
  let detailRowCount = 0;
  for (const bucket of mainBuckets.values()) {
    const row = buildMainRow(bucket, warnings);
    detailRowCount += row.details.length;
    rows.push(row);
  }

  return {
    rows,
    warnings,
    stats: {
      receivedRecordCount: input.length,
      uniqueRecordCount: seen.size,
      duplicatesDropped,
      invalidRecordsSkipped,
      mainRowCount: rows.length,
      detailRowCount,
    },
  };
}
