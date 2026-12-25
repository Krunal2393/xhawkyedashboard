import { describe, expect, it } from 'vitest';
import { fetchMockPositions, generateMockPositionRecords } from '../../services/mockPositionApi';
import type { ApiRecord } from '../../types/position.types';
import { calculateViolationFlag, futuresEquivalent, sumDecimal } from '../positionCalculations';
import { getRecordIdentity, processPositionData } from '../positionDataProcessor';

let sequence = 0;

const SAIL_FUT = { Symbol: 'SAIL', SCRIPT: 'SAIL 29Dec2026 FUTURES', SPAN_DELTA: 1, LTP: 154.7, SPOT: 154.46 };
const SAIL_CE = { Symbol: 'SAIL', SCRIPT: 'SAIL 29Dec2026 160 CE', SPAN_DELTA: 0.4, LTP: 2.35, SPOT: 154.46 };
const AMBUJA_FUT = { Symbol: 'AMBUJACEM', SCRIPT: 'AMBUJACEM 29Dec2026 FUTURES', SPAN_DELTA: 1, LTP: 327.4, SPOT: 326.95 };
const PRO = { ClientID: '90372', NAME: 'PRO', BranchId: 'PRO' };
const M001 = { ClientID: 'M001', NAME: 'M001', BranchId: 'CLIENT' };

function record(overrides: Partial<ApiRecord>): ApiRecord {
  sequence += 1;
  return {
    RecordId: `R${sequence}`,
    RecordSource: 'TRADE',
    ...PRO,
    ...SAIL_FUT,
    DEALERID: null,
    Zone: '',
    Product: '',
    BaseQty: 0,
    IntradayBuyQty: 0,
    IntradaySellQty: 0,
    PositionQty: 0,
    ...overrides,
  };
}

/** Base position: belongs to the client, no dealer. */
const base = (qty: number, overrides: Partial<ApiRecord> = {}) =>
  record({ RecordSource: 'BASE', BaseQty: qty, ...overrides });
/** Opening position carried into today. */
const opening = (qty: number, overrides: Partial<ApiRecord> = {}) =>
  record({ PositionType: 'BD', PositionQty: qty, ...overrides });
const buy = (dealer: string, qty: number, overrides: Partial<ApiRecord> = {}) =>
  record({ DEALERID: dealer, IntradayBuyQty: qty, PositionQty: qty, ...overrides });
const sell = (dealer: string, qty: number, overrides: Partial<ApiRecord> = {}) =>
  record({ DEALERID: dealer, IntradaySellQty: qty, PositionQty: -qty, ...overrides });

/**
 * Fixture (records deliberately interleaved):
 *
 *  90372 / SAIL          base  +47,000 fut, +9,400 of the 160 CE (delta 0.4)
 *    (client)  FUTURES   base 47,000, opening 47,000
 *    JVSS02    FUTURES   buy 9,400, buy 4,700, sell 4,700      → net +9,400
 *    JVGC04    FUTURES   sell 4,700                            → net −4,700
 *    (client)  160 CE    base 9,400, opening 9,400
 *    JVSS02    160 CE    buy 4,700                             → net +4,700
 *      FutEq base = 47,000 + 9,400×0.4          = 50,760
 *      FutEq EOD  = 47,000 + 9,400 − 4,700 + (9,400 + 4,700)×0.4 = 57,340  → violation 6,580
 *
 *  90372 / AMBUJACEM     base 6,000, opening 6,000, JVSS02 sells 2,100 → EOD 3,900, reduced, clean
 *  M001  / SAIL          base 14,100, nothing today              → EOD 0, clean
 */
function fixture(): ApiRecord[] {
  return [
    base(47000),
    buy('JVSS02', 9400),
    base(14100, M001),
    opening(47000),
    base(6000, AMBUJA_FUT),
    base(9400, SAIL_CE),
    buy('JVSS02', 4700),
    sell('JVGC04', 4700),
    opening(9400, SAIL_CE),
    opening(6000, AMBUJA_FUT),
    sell('JVSS02', 4700),
    buy('JVSS02', 4700, SAIL_CE),
    sell('JVSS02', 2100, AMBUJA_FUT),
  ];
}

describe('Level 1 grouping', () => {
  it('groups interleaved raw records by client + scrip, in first-seen order', () => {
    const { rows, stats } = processPositionData(fixture());
    expect(rows.map((r) => r.id)).toEqual(['90372|SAIL', 'M001|SAIL', '90372|AMBUJACEM']);
    expect(stats).toMatchObject({ receivedRecordCount: 13, uniqueRecordCount: 13, mainRowCount: 3, detailRowCount: 8 });
  });

  it('carries the client attributes onto the row', () => {
    expect(processPositionData(fixture()).rows[1]).toMatchObject({
      ClientID: 'M001',
      Symbol: 'SAIL',
      NAME: 'M001',
      BranchId: 'CLIENT',
      Zone: '',
      Product: '',
      FAMILY: '',
    });
  });

  it('adds futures-equivalent positions across all contracts and dealers of the scrip', () => {
    const [sail] = processPositionData(fixture()).rows;
    expect(sail.FutEqBasePosition).toBe(50760);
    expect(sail.FutEqEODPosition).toBe(57340);
  });

  it('flags an increased position and prices the penalty from the spot', () => {
    const [sail] = processPositionData(fixture()).rows;
    expect(sail.ViolationFlag).toBe(true);
    expect(sail.ViolationQty).toBe(6580); // 57,340 − 50,760
    expect(sail.PENALTY).toBe(10163.47); // 6,580 × 154.46 × 1%
  });

  it('leaves reduced and untouched positions clean', () => {
    const [, m001, ambuja] = processPositionData(fixture()).rows;
    expect(ambuja).toMatchObject({ FutEqBasePosition: 6000, FutEqEODPosition: 3900, ViolationFlag: false, ViolationQty: 0, PENALTY: 0 });
    expect(m001).toMatchObject({ FutEqBasePosition: 14100, FutEqEODPosition: 0, ViolationFlag: false, ViolationQty: 0, PENALTY: 0 });
  });

  it('charges the minimum penalty when the price master has no spot', () => {
    const { rows } = processPositionData([base(4700, { SPOT: null }), opening(4700, { SPOT: null }), buy('JVSS02', 4700, { SPOT: null })]);
    expect(rows[0]).toMatchObject({ ViolationFlag: true, ViolationQty: 4700, PENALTY: 5000, SPOT: null });
  });
});

describe('Level 2 grouping', () => {
  it('lists one row per dealer + contract, with base positions on the client row', () => {
    const [sail] = processPositionData(fixture()).rows;
    expect(sail.details.map((d) => [d.DEALERID, d.SCRIPT])).toEqual([
      ['', 'SAIL 29Dec2026 FUTURES'],
      ['JVSS02', 'SAIL 29Dec2026 FUTURES'],
      ['', 'SAIL 29Dec2026 160 CE'],
      ['JVGC04', 'SAIL 29Dec2026 FUTURES'],
      ['JVSS02', 'SAIL 29Dec2026 160 CE'],
    ]);
  });

  it('adds per-record quantities and reads contract attributes once', () => {
    const [sail] = processPositionData(fixture()).rows;
    expect(sail.details[1]).toMatchObject({
      DEALERID: 'JVSS02',
      IntradayBuyQty: 14100, // 9,400 + 4,700
      IntradaySellQty: 4700,
      NewQty: 9400, // buy − sell
      BASE_POS: 0,
      CF_POSN: 9400,
      LTP: 154.7, // repeated on 3 trades, read once
      SPOT: 154.46,
      SPAN_DELTA: 1,
      FutEqBasePosition: 0,
      FutEqEODPosition: 9400,
      NewCurrentFutEqOI: null,
    });
    expect(sail.details[0]).toMatchObject({ DEALERID: '', BASE_POS: 47000, CF_POSN: 47000, IntradayBuyQty: 0 });
  });

  it('applies the SPAN delta to option contracts', () => {
    const [sail] = processPositionData(fixture()).rows;
    expect(sail.details[2]).toMatchObject({ BASE_POS: 9400, SPAN_DELTA: 0.4, FutEqBasePosition: 3760, FutEqEODPosition: 3760 });
    expect(sail.details[4]).toMatchObject({ CF_POSN: 4700, FutEqEODPosition: 1880 });
  });

  it('Level 1 equals the sum of its Level 2 rows — nothing counted twice', () => {
    for (const row of processPositionData(fixture()).rows) {
      expect(row.FutEqBasePosition).toBe(sumDecimal(row.details.map((d) => d.FutEqBasePosition)));
      expect(row.FutEqEODPosition).toBe(sumDecimal(row.details.map((d) => d.FutEqEODPosition)));
    }
  });

  it('builds deterministic, unique ids that embed the parent id', () => {
    const first = processPositionData(fixture());
    const second = processPositionData(fixture().reverse());
    const ids = (data: typeof first) => data.rows.flatMap((r) => [r.id, ...r.details.map((d) => d.id)]).sort();
    expect(ids(first)).toEqual(ids(second));
    expect(new Set(ids(first)).size).toBe(ids(first).length);
    for (const row of first.rows) {
      for (const detail of row.details) expect(detail.id.startsWith(`${row.id}|`)).toBe(true);
    }
  });

  it('defaults a missing SPAN delta to 1, as the feed does', () => {
    const { rows } = processPositionData([base(4700, { SPAN_DELTA: undefined } as unknown as Partial<ApiRecord>)]);
    expect(rows[0].details[0]).toMatchObject({ SPAN_DELTA: 1, FutEqBasePosition: 4700 });
  });
});

describe('Level 3 raw records', () => {
  it('hands back the original objects, untouched and by reference', () => {
    const input = fixture();
    const snapshot = JSON.stringify(input);
    const jvss02Futures = processPositionData(input).rows[0].details[1];
    expect(jvss02Futures.rawRecords).toHaveLength(3);
    expect(jvss02Futures.rawRecords[0]).toBe(input[1]);
    expect(jvss02Futures.rawRecords[1]).toBe(input[6]);
    expect(jvss02Futures.rawRecords[2]).toBe(input[10]);
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it('places every record under exactly one parent', () => {
    const input = fixture();
    const { rows } = processPositionData(input);
    const placed = rows.flatMap((r) => r.details.flatMap((d) => d.rawRecords));
    expect(placed).toHaveLength(input.length);
    expect(new Set(placed).size).toBe(input.length);
    for (const row of rows) {
      for (const detail of row.details) {
        for (const raw of detail.rawRecords) {
          expect([raw.ClientID, raw.Symbol]).toEqual([row.ClientID, row.Symbol]);
          expect([raw.DEALERID ?? '', raw.SCRIPT]).toEqual([detail.DEALERID, detail.SCRIPT]);
        }
      }
    }
  });

  it('keeps source-specific extra fields on the records', () => {
    const { rows } = processPositionData([base(4700, { BaseDate: '2026-12-21', ClearingMemberCode: 'M70117' })]);
    expect(rows[0].details[0].rawRecords[0]).toMatchObject({ BaseDate: '2026-12-21', ClearingMemberCode: 'M70117' });
  });
});

describe('duplicates and bad input', () => {
  it('drops a record delivered twice so it is not counted twice', () => {
    const input = fixture();
    const clean = processPositionData(input);
    const result = processPositionData([...input, { ...input[1] }]);
    expect(result.stats).toMatchObject({ receivedRecordCount: 14, uniqueRecordCount: 13, duplicatesDropped: 1 });
    expect(result.rows[0].FutEqEODPosition).toBe(clean.rows[0].FutEqEODPosition);
    expect(result.rows[0].details[1].rawRecords).toHaveLength(3);
  });

  it('identifies records by RecordId, or by content when there is none', () => {
    const a = record({ RecordId: 'T1' });
    expect(getRecordIdentity({ ...a, TradeQty: 1 })).toBe(getRecordIdentity(a));
    expect(getRecordIdentity({ ...a, RecordId: 'T2' })).not.toBe(getRecordIdentity(a));
    const noId = record({ RecordId: '' });
    expect(getRecordIdentity({ ...noId })).toBe(getRecordIdentity(noId));
    expect(getRecordIdentity({ ...noId, PositionQty: 150 })).not.toBe(getRecordIdentity(noId));
  });

  it('treats null and missing numbers as zero without throwing', () => {
    const broken = buy('JVSS02', 4700, { IntradaySellQty: null, LTP: undefined } as unknown as Partial<ApiRecord>);
    delete (broken as Record<string, unknown>).BaseQty;
    const { rows } = processPositionData([broken, buy('JVSS02', 4700)]);
    expect(rows[0].details[0]).toMatchObject({ IntradayBuyQty: 9400, IntradaySellQty: 0, BASE_POS: 0, LTP: 154.7 });
  });

  it('returns an empty result for empty, null or non-array responses', () => {
    for (const input of [[], null, undefined, { records: [] } as unknown as ApiRecord[]]) {
      const result = processPositionData(input);
      expect(result.rows).toEqual([]);
      expect(result.stats.mainRowCount).toBe(0);
    }
  });

  it('skips entries that are not objects', () => {
    const result = processPositionData([null, 'x', base(4700)] as unknown as ApiRecord[]);
    expect(result.stats).toMatchObject({ invalidRecordsSkipped: 2, uniqueRecordCount: 1, mainRowCount: 1 });
  });

  it('warns when a contract attribute disagrees inside a group', () => {
    const { rows, warnings } = processPositionData([buy('JVSS02', 4700, { SPAN_DELTA: 0.4 }), buy('JVSS02', 4700, { SPAN_DELTA: 0.5 })]);
    expect(rows[0].details[0].SPAN_DELTA).toBe(0.4);
    expect(warnings).toContainEqual(expect.objectContaining({ level: 'detail', field: 'SPAN_DELTA' }));
  });
});

describe('real sample: the five positions of final_Output.xlsx', () => {
  // The base positions supplied in MWPLBASEPOS02, as the live API returns them.
  const live = [
    base(6000, AMBUJA_FUT),
    base(558000, { Symbol: 'MANAPPURAM', SCRIPT: 'MANAPPURAM 29Dec2026 FUTURES', LTP: null, SPOT: null }),
    base(5367400, { LTP: null, SPOT: null }),
    base(120000, { ...M001, ...AMBUJA_FUT }),
    base(1391200, { ...M001, LTP: null, SPOT: null }),
  ];

  it('reproduces FutEqBasePosition, FutEqEODPosition, VoilationQty and PENALTY', () => {
    const { rows } = processPositionData(live);
    expect(rows.map((r) => [r.ClientID, r.NAME, r.BranchId, r.Symbol, r.FutEqBasePosition, r.FutEqEODPosition, r.ViolationQty, r.PENALTY])).toEqual([
      ['90372', 'PRO', 'PRO', 'AMBUJACEM', 6000, 0, 0, 0],
      ['90372', 'PRO', 'PRO', 'MANAPPURAM', 558000, 0, 0, 0],
      ['90372', 'PRO', 'PRO', 'SAIL', 5367400, 0, 0, 0],
      ['M001', 'M001', 'CLIENT', 'AMBUJACEM', 120000, 0, 0, 0],
      ['M001', 'M001', 'CLIENT', 'SAIL', 1391200, 0, 0, 0],
    ]);
    expect(rows.every((r) => !r.ViolationFlag)).toBe(true);
  });
});

describe('demo dataset', () => {
  const records = generateMockPositionRecords();
  const result = processPositionData(records);

  it('is deterministic and returned as one flat response', async () => {
    expect(generateMockPositionRecords()).toEqual(records);
    const response = await fetchMockPositions({ delayMs: 0 });
    expect(Array.isArray(response)).toBe(true);
    expect(response).toEqual(records);
  });

  it('is diverse enough to exercise every level', () => {
    const count = (field: string) => new Set(records.map((r) => r[field])).size;
    expect(count('ClientID')).toBeGreaterThanOrEqual(10);
    expect(count('Symbol')).toBeGreaterThanOrEqual(5);
    expect(count('DEALERID')).toBeGreaterThanOrEqual(6);
    expect(count('RecordSource')).toBe(2);
    expect(result.rows.some((r) => r.ViolationFlag)).toBe(true);
    expect(result.rows.some((r) => !r.ViolationFlag)).toBe(true);
    expect(result.rows.some((r) => r.FutEqEODPosition < 0)).toBe(true);
    expect(result.rows.some((r) => r.FutEqEODPosition > 0)).toBe(true);
    expect(result.rows.some((r) => r.details.length > 2)).toBe(true);
    expect(result.rows.some((r) => r.details.some((d) => d.rawRecords.length > 2))).toBe(true);
  });

  it('contains one duplicate, which is dropped, and no inconsistent groups', () => {
    expect(result.stats.duplicatesDropped).toBe(1);
    expect(result.stats.uniqueRecordCount).toBe(records.length - 1);
    expect(result.warnings).toEqual([]);
  });

  it('reconciles: Level 1 equals an independent recomputation from the raw records', () => {
    for (const row of result.rows) {
      const seen = new Set<string>();
      const mine = records.filter((r) => {
        if (r.ClientID !== row.ClientID || r.Symbol !== row.Symbol || seen.has(r.RecordId)) return false;
        seen.add(r.RecordId);
        return true;
      });
      const baseEq = sumDecimal(mine.map((r) => futuresEquivalent(r.BaseQty, r.SPAN_DELTA)));
      const eodEq = sumDecimal(mine.map((r) => futuresEquivalent(r.PositionQty, r.SPAN_DELTA)));
      expect(row.FutEqBasePosition).toBeCloseTo(baseEq, 2);
      expect(row.FutEqEODPosition).toBeCloseTo(eodEq, 2);
      expect(row.ViolationFlag).toBe(calculateViolationFlag(row.FutEqBasePosition, row.FutEqEODPosition));
      expect(sumDecimal(row.details.map((d) => d.rawRecords.length))).toBe(mine.length);
    }
  });
});
