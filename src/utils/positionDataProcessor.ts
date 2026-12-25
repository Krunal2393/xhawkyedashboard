/**
 * Turns the single flat API response into the three-level hierarchy:
 *
 *   ApiRecord[]  →  MainGridRow (client + scrip)
 *                     └─ DetailGridRow (dealer + contract)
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
  calculatePenalty,
  calculateViolationFlag,
  calculateViolationQty,
  futuresEquivalent,
  netIntradayQty,
  resolveSnapshot,
  sumDecimal,
  toFiniteNumber,
} from './positionCalculations';

/* ------------------------------ Grouping keys ----------------------------- */

/** Level 1 grouping: the MWPL ban applies per client per underlying scrip. */
export const MAIN_GROUP_KEYS = ['ClientID', 'Symbol'] as const;

/**
 * Level 2 grouping, applied inside each Level 1 group. Base positions have no
 * dealer, so each contract gets one "client" row plus one row per dealer who
 * traded it.
 */
export const DETAIL_GROUP_KEYS = ['DEALERID', 'SCRIPT'] as const;

/* ---------------------------- Aggregation rules --------------------------- */

/**
 * How each Level 2 column is derived from the raw records of one
 * dealer + contract group.
 *
 *  - 'sum'      per-record amount; add the records up.
 *  - 'snapshot' describes the contract and is repeated on every record; read
 *               it once. Summing it would multiply it by the record count.
 *  - 'formula'  computed from other Level 2 values (see positionCalculations).
 */
export const DETAIL_AGGREGATION = {
  IntradayBuyQty: 'sum',
  IntradaySellQty: 'sum',
  BASE_POS: 'sum', // Σ BaseQty
  CF_POSN: 'sum', // Σ PositionQty
  LTP: 'snapshot',
  SPOT: 'snapshot',
  SPAN_DELTA: 'snapshot',
  FutEqBasePosition: 'formula', // BASE_POS × SPAN_DELTA
  FutEqEODPosition: 'formula', // CF_POSN × SPAN_DELTA
  NewQty: 'formula', // IntradayBuyQty − IntradaySellQty
  NewCurrentFutEqOI: 'none', // no source column yet
} as const;

/**
 * How each Level 1 column is derived for one client + scrip group.
 *
 *  - 'sumOfDetails' add the already-resolved Level 2 values, never the raw records.
 *  - 'snapshot'     client / scrip attribute repeated on every record.
 *  - 'rule'         MWPL ban rule from positionCalculations.ts.
 */
export const MAIN_AGGREGATION = {
  FutEqBasePosition: 'sumOfDetails',
  FutEqEODPosition: 'sumOfDetails',
  NAME: 'snapshot',
  Zone: 'snapshot',
  BranchId: 'snapshot',
  FAMILY: 'snapshot',
  Product: 'snapshot',
  SPOT: 'snapshot',
  ViolationFlag: 'rule',
  ViolationQty: 'rule',
  PENALTY: 'rule',
} as const;

/* --------------------------------- Helpers -------------------------------- */

const KEY_SEPARATOR = '|';

function keyPart(value: unknown): string {
  if (value === null || value === undefined || value === '') return '∅';
  return String(value).split(KEY_SEPARATOR).join('%7C');
}

/** Deterministic id from the grouping fields, e.g. "90372|SAIL". */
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
 * Identity of a record for de-duplication: the source row id when the API
 * supplies one, otherwise the full content of the record.
 */
export function getRecordIdentity(record: ApiRecord): string {
  const recordId = record.RecordId;
  if (recordId !== null && recordId !== undefined && recordId !== '') return `I:${String(recordId)}`;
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
  const snap = (field: string) => readSnapshot(records, field, 'detail', id, warnings);

  const IntradayBuyQty = sumField(records, 'IntradayBuyQty');
  const IntradaySellQty = sumField(records, 'IntradaySellQty');
  const BASE_POS = sumField(records, 'BaseQty');
  const CF_POSN = sumField(records, 'PositionQty');
  // The feed defaults a missing delta to 1; do the same if a record arrives without one.
  const SPAN_DELTA = toFiniteNumber(snap('SPAN_DELTA')) ?? 1;

  return {
    id,
    DEALERID: text(first.DEALERID),
    SCRIPT: text(first.SCRIPT),
    IntradayBuyQty,
    IntradaySellQty,
    BASE_POS,
    CF_POSN,
    LTP: toFiniteNumber(snap('LTP')),
    SPOT: toFiniteNumber(snap('SPOT')),
    SPAN_DELTA,
    FutEqBasePosition: futuresEquivalent(BASE_POS, SPAN_DELTA),
    FutEqEODPosition: futuresEquivalent(CF_POSN, SPAN_DELTA),
    NewQty: netIntradayQty(IntradayBuyQty, IntradaySellQty),
    NewCurrentFutEqOI: null,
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
  const SPOT = toFiniteNumber(snap('SPOT'));

  const ViolationFlag = calculateViolationFlag(FutEqBasePosition, FutEqEODPosition);
  const ViolationQty = calculateViolationQty(FutEqBasePosition, FutEqEODPosition);

  return {
    id,
    ClientID: text(first.ClientID),
    Symbol: text(first.Symbol),
    NAME: text(snap('NAME')),
    FutEqBasePosition,
    Zone: text(snap('Zone')),
    FutEqEODPosition,
    BranchId: text(snap('BranchId')),
    ViolationFlag,
    FAMILY: text(snap('FAMILY')),
    ViolationQty,
    Product: text(snap('Product')),
    PENALTY: calculatePenalty(ViolationFlag, ViolationQty, SPOT),
    SPOT,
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
