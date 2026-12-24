import { describe, expect, it } from 'vitest';
import { fetchMockPositions, generateMockPositionRecords } from '../../services/mockPositionApi';
import type { ApiRecord } from '../../types/position.types';
import { sumDecimal } from '../positionCalculations';
import { getRecordIdentity, processPositionData } from '../positionDataProcessor';

let tradeCounter = 0;

/** One trade row. Position-level fields default to a single dealer + script snapshot. */
function trade(overrides: Partial<ApiRecord> = {}): ApiRecord {
  tradeCounter += 1;
  return {
    ClientID: 'MUM10001',
    Symbol: 'NIFTY',
    NAME: 'Rajesh Shah',
    DEALERID: 'DLR-MUM-01',
    SCRIPT: 'NIFTY26DECFUT',
    Zone: 'West',
    BranchId: 'MUM001',
    FAMILY: 'FAM-SHAH',
    Product: 'INDEX',
    FutEqBasePosition: 150,
    FutEqEODPosition: 300,
    IntradayBuyQty: 75,
    IntradaySellQty: 0,
    BASE_POS: 150,
    CF_POSN: 300,
    LTP: 26173.72,
    SPOT: 26142.35,
    SPAN_DELTA: 1,
    NewQty: 75,
    NewCurrentFutEqOI: 300,
    ViolationFlag: false,
    ViolationQty: 0,
    PENALTY: 0,
    TradeDate: '2026-12-24',
    Exchange: 'NSE',
    Segment: 'NFO',
    OrderId: `ORD${tradeCounter}`,
    TradeId: `TRD${tradeCounter}`,
    TradePrice: 26170,
    TradeQty: 75,
    ...overrides,
  };
}

/**
 * Fixture: 2 clients, 3 client+symbol groups, 4 dealer+script groups, 8 trades.
 *
 *  MUM10001 / NIFTY
 *    DLR-MUM-01 / NIFTY26DECFUT      2 trades  FutEq base 150  eod 300
 *    DLR-MUM-02 / NIFTY26DEC26250CE  3 trades  FutEq base -40  eod 110
 *  MUM10001 / RELIANCE
 *    DLR-MUM-01 / RELIANCE26DECFUT   1 trade   FutEq base 500  eod 0
 *  JAI20002 / NIFTY
 *    DLR-JAI-01 / NIFTY26DECFUT      2 trades  FutEq base -75  eod -225  (violation)
 */
function fixture(): ApiRecord[] {
  const option = {
    DEALERID: 'DLR-MUM-02',
    SCRIPT: 'NIFTY26DEC26250CE',
    BASE_POS: -75,
    CF_POSN: 225,
    LTP: 212.4,
    SPAN_DELTA: 0.49,
    FutEqBasePosition: -40,
    FutEqEODPosition: 110,
    NewCurrentFutEqOI: 110,
  };
  const reliance = {
    Symbol: 'RELIANCE',
    SCRIPT: 'RELIANCE26DECFUT',
    Product: 'STOCK',
    BASE_POS: 500,
    CF_POSN: 0,
    LTP: 1544.65,
    SPOT: 1542.8,
    FutEqBasePosition: 500,
    FutEqEODPosition: 0,
    NewCurrentFutEqOI: 0,
  };
  const jaipur = {
    ClientID: 'JAI20002',
    NAME: 'Sunita Rathore',
    DEALERID: 'DLR-JAI-01',
    Zone: 'North',
    BranchId: 'JAI001',
    FAMILY: 'FAM-RATHORE',
    BASE_POS: -75,
    CF_POSN: -225,
    FutEqBasePosition: -75,
    FutEqEODPosition: -225,
    NewCurrentFutEqOI: 225,
    ViolationFlag: true,
    ViolationQty: 150,
    PENALTY: 1960.68,
  };
  return [
    trade({ IntradayBuyQty: 75, IntradaySellQty: 0, NewQty: 75 }),
    trade({ ...option, IntradayBuyQty: 150, IntradaySellQty: 0, NewQty: 150 }),
    trade({ ...jaipur, IntradayBuyQty: 0, IntradaySellQty: 75, NewQty: -75 }),
    trade({ IntradayBuyQty: 75, IntradaySellQty: 0, NewQty: 75 }),
    trade({ ...reliance, IntradayBuyQty: 0, IntradaySellQty: 500, NewQty: -500 }),
    trade({ ...option, IntradayBuyQty: 225, IntradaySellQty: 0, NewQty: 225 }),
    trade({ ...jaipur, IntradayBuyQty: 0, IntradaySellQty: 75, NewQty: -75 }),
    trade({ ...option, IntradayBuyQty: 0, IntradaySellQty: 75, NewQty: -75 }),
  ];
}

describe('Level 1 grouping', () => {
  it('groups interleaved raw records by client + symbol, in first-seen order', () => {
    const { rows, stats } = processPositionData(fixture());
    expect(rows.map((r) => r.id)).toEqual(['MUM10001|NIFTY', 'JAI20002|NIFTY', 'MUM10001|RELIANCE']);
    expect(stats).toMatchObject({ receivedRecordCount: 8, uniqueRecordCount: 8, mainRowCount: 3, detailRowCount: 4 });
  });

  it('carries the client attributes onto the row', () => {
    const row = processPositionData(fixture()).rows[1];
    expect(row).toMatchObject({
      ClientID: 'JAI20002',
      Symbol: 'NIFTY',
      NAME: 'Sunita Rathore',
      Zone: 'North',
      BranchId: 'JAI001',
      FAMILY: 'FAM-RATHORE',
      Product: 'INDEX',
    });
  });

  it('sums FutEq positions over dealer + script rows, not over trades', () => {
    const [nifty] = processPositionData(fixture()).rows;
    // 150 + (-40) and 300 + 110 — one value per dealer+script.
    expect(nifty.FutEqBasePosition).toBe(110);
    expect(nifty.FutEqEODPosition).toBe(410);
    // What naive summing of all 5 trade rows would have produced:
    expect(nifty.FutEqBasePosition).not.toBe(150 * 2 + -40 * 3);
  });

  it('reads violation quantity and penalty once per group', () => {
    const jaipur = processPositionData(fixture()).rows[1];
    expect(jaipur.ViolationFlag).toBe(true);
    expect(jaipur.ViolationQty).toBe(150); // not 300
    expect(jaipur.PENALTY).toBe(1960.68); // not 3921.36
  });

  it('keeps non-violation rows clean', () => {
    const [nifty, , reliance] = processPositionData(fixture()).rows;
    for (const row of [nifty, reliance]) {
      expect(row).toMatchObject({ ViolationFlag: false, ViolationQty: 0, PENALTY: 0 });
    }
  });
});

describe('Level 2 grouping', () => {
  it('lists exactly the dealer + script rows of its parent', () => {
    const [nifty, jaipur, reliance] = processPositionData(fixture()).rows;
    expect(nifty.details.map((d) => [d.DEALERID, d.SCRIPT])).toEqual([
      ['DLR-MUM-01', 'NIFTY26DECFUT'],
      ['DLR-MUM-02', 'NIFTY26DEC26250CE'],
    ]);
    expect(jaipur.details.map((d) => d.DEALERID)).toEqual(['DLR-JAI-01']);
    expect(reliance.details.map((d) => d.SCRIPT)).toEqual(['RELIANCE26DECFUT']);
  });

  it('adds per-trade quantities and reads position snapshots once', () => {
    const option = processPositionData(fixture()).rows[0].details[1];
    expect(option).toMatchObject({
      IntradayBuyQty: 375, // 150 + 225 + 0
      IntradaySellQty: 75, // 0 + 0 + 75
      NewQty: 300, // 150 + 225 - 75
      BASE_POS: -75, // repeated on 3 trades, read once
      CF_POSN: 225,
      LTP: 212.4,
      SPOT: 26142.35,
      SPAN_DELTA: 0.49,
      FutEqBasePosition: -40,
      FutEqEODPosition: 110,
      NewCurrentFutEqOI: 110,
    });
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
});

describe('Level 3 raw records', () => {
  it('hands back the original objects, untouched and by reference', () => {
    const input = fixture();
    const snapshot = JSON.stringify(input);
    const { rows } = processPositionData(input);
    const option = rows[0].details[1];
    expect(option.rawRecords).toHaveLength(3);
    expect(option.rawRecords[0]).toBe(input[1]);
    expect(option.rawRecords[1]).toBe(input[5]);
    expect(option.rawRecords[2]).toBe(input[7]);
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
        for (const record of detail.rawRecords) {
          expect([record.ClientID, record.Symbol]).toEqual([row.ClientID, row.Symbol]);
          expect([record.DEALERID, record.SCRIPT]).toEqual([detail.DEALERID, detail.SCRIPT]);
        }
      }
    }
  });

  it('keeps unknown extra fields on the records', () => {
    const { rows } = processPositionData([trade({ Remarks: 'Algo slice', StrikePrice: null })]);
    expect(rows[0].details[0].rawRecords[0]).toMatchObject({ Remarks: 'Algo slice', StrikePrice: null });
  });
});

describe('duplicates and bad input', () => {
  it('drops a record delivered twice so it is not counted twice', () => {
    const input = fixture();
    const withDuplicate = [...input, { ...input[1] }];
    const clean = processPositionData(input);
    const result = processPositionData(withDuplicate);
    expect(result.stats).toMatchObject({ receivedRecordCount: 9, uniqueRecordCount: 8, duplicatesDropped: 1 });
    expect(result.rows[0].details[1].IntradayBuyQty).toBe(clean.rows[0].details[1].IntradayBuyQty);
    expect(result.rows[0].details[1].rawRecords).toHaveLength(3);
  });

  it('identifies records by trade identity, or by content when there is no TradeId', () => {
    const a = trade({ TradeId: 'T1' });
    expect(getRecordIdentity({ ...a, TradePrice: 1 })).toBe(getRecordIdentity(a));
    expect(getRecordIdentity({ ...a, Exchange: 'MCX' })).not.toBe(getRecordIdentity(a));
    const noId = trade({ TradeId: '' });
    expect(getRecordIdentity({ ...noId })).toBe(getRecordIdentity(noId));
    expect(getRecordIdentity({ ...noId, TradeQty: 150 })).not.toBe(getRecordIdentity(noId));
  });

  it('treats null and missing numbers as zero without throwing', () => {
    const broken = trade({ IntradayBuyQty: null, LTP: undefined, ViolationQty: null } as unknown as Partial<ApiRecord>);
    delete (broken as Record<string, unknown>).BASE_POS;
    const { rows } = processPositionData([broken, trade({ IntradayBuyQty: 150 })]);
    const detail = rows[0].details[0];
    expect(detail.IntradayBuyQty).toBe(150);
    expect(detail.BASE_POS).toBe(150); // taken from the record that has it
    expect(detail.LTP).toBe(26173.72);
    expect(rows[0].ViolationQty).toBe(0);
  });

  it('returns an empty result for empty, null or non-array responses', () => {
    for (const input of [[], null, undefined, { data: [] } as unknown as ApiRecord[]]) {
      const result = processPositionData(input);
      expect(result.rows).toEqual([]);
      expect(result.stats.mainRowCount).toBe(0);
    }
  });

  it('skips entries that are not objects', () => {
    const result = processPositionData([null, 'x', trade()] as unknown as ApiRecord[]);
    expect(result.stats).toMatchObject({ invalidRecordsSkipped: 2, uniqueRecordCount: 1, mainRowCount: 1 });
  });

  it('warns when a snapshot field disagrees inside a group', () => {
    const { rows, warnings } = processPositionData([trade({ BASE_POS: 150 }), trade({ BASE_POS: 225 })]);
    expect(rows[0].details[0].BASE_POS).toBe(150);
    expect(warnings).toEqual([expect.objectContaining({ level: 'detail', field: 'BASE_POS' })]);
  });
});

describe('mock API dataset', () => {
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
    expect(count('Symbol')).toBeGreaterThanOrEqual(8);
    expect(count('DEALERID')).toBeGreaterThanOrEqual(10);
    expect(count('Zone')).toBe(4);
    expect(count('Product')).toBe(4);
    expect(result.rows.some((r) => r.ViolationFlag)).toBe(true);
    expect(result.rows.some((r) => !r.ViolationFlag)).toBe(true);
    expect(result.rows.some((r) => r.FutEqEODPosition < 0)).toBe(true);
    expect(result.rows.some((r) => r.FutEqEODPosition > 0)).toBe(true);
    expect(result.rows.some((r) => r.details.length > 1)).toBe(true);
    expect(result.rows.some((r) => r.details.some((d) => d.rawRecords.length > 1))).toBe(true);
  });

  it('contains one duplicate, which is dropped, and no inconsistent groups', () => {
    expect(result.stats.duplicatesDropped).toBe(1);
    expect(result.stats.uniqueRecordCount).toBe(records.length - 1);
    expect(result.warnings).toEqual([]);
  });

  it('reconciles: Level 1 totals equal an independent recomputation from raw records', () => {
    for (const row of result.rows) {
      const perDealerScript = new Map<string, ApiRecord>();
      const seenTrades = new Set<string>();
      for (const record of records) {
        if (record.ClientID !== row.ClientID || record.Symbol !== row.Symbol) continue;
        if (seenTrades.has(record.TradeId)) continue;
        seenTrades.add(record.TradeId);
        perDealerScript.set(`${record.DEALERID}/${record.SCRIPT}`, record);
      }
      const positions = [...perDealerScript.values()];
      expect(row.FutEqBasePosition).toBe(sumDecimal(positions.map((r) => r.FutEqBasePosition)));
      expect(row.FutEqEODPosition).toBe(sumDecimal(positions.map((r) => r.FutEqEODPosition)));
      expect(row.details).toHaveLength(positions.length);
      expect(sumDecimal(row.details.map((d) => d.rawRecords.length))).toBe(seenTrades.size);
    }
  });
});
