/**
 * Mock of the single position API. Returns ONE flat array of trade-level
 * records, the same shape the real endpoint is expected to return.
 *
 * Everything in this file simulates the BACKEND. The numbers it produces
 * (positions, violation quantities, penalties) are synthetic test data and are
 * not business rules — the frontend never re-derives them this way.
 *
 * Data is generated from a fixed seed, so every load returns identical records.
 *
 * URL switches for manual testing:
 *   ?mock=error        the request fails
 *   ?mock=empty        the request succeeds with no records
 *   ?mockClients=2000  number of clients to generate (default 18)
 */
import type { ApiRecord } from '../types/position.types';
import { roundTo } from '../utils/positionCalculations';

interface SymbolSpec {
  Symbol: string;
  Product: string;
  Exchange: string;
  Segment: string;
  lotSize: number;
  spot: number;
  strikeStep: number;
  priceDecimals: number;
}

const SYMBOLS: SymbolSpec[] = [
  { Symbol: 'NIFTY', Product: 'INDEX', Exchange: 'NSE', Segment: 'NFO', lotSize: 75, spot: 26142.35, strikeStep: 50, priceDecimals: 2 },
  { Symbol: 'BANKNIFTY', Product: 'INDEX', Exchange: 'NSE', Segment: 'NFO', lotSize: 35, spot: 59218.6, strikeStep: 100, priceDecimals: 2 },
  { Symbol: 'RELIANCE', Product: 'STOCK', Exchange: 'NSE', Segment: 'NFO', lotSize: 500, spot: 1542.8, strikeStep: 20, priceDecimals: 2 },
  { Symbol: 'HDFCBANK', Product: 'STOCK', Exchange: 'NSE', Segment: 'NFO', lotSize: 550, spot: 998.45, strikeStep: 10, priceDecimals: 2 },
  { Symbol: 'ICICIBANK', Product: 'STOCK', Exchange: 'NSE', Segment: 'NFO', lotSize: 700, spot: 1386.2, strikeStep: 20, priceDecimals: 2 },
  { Symbol: 'INFY', Product: 'STOCK', Exchange: 'NSE', Segment: 'NFO', lotSize: 400, spot: 1611.75, strikeStep: 20, priceDecimals: 2 },
  { Symbol: 'TCS', Product: 'STOCK', Exchange: 'NSE', Segment: 'NFO', lotSize: 175, spot: 3248.1, strikeStep: 20, priceDecimals: 2 },
  { Symbol: 'SBIN', Product: 'STOCK', Exchange: 'NSE', Segment: 'NFO', lotSize: 750, spot: 912.3, strikeStep: 10, priceDecimals: 2 },
  { Symbol: 'USDINR', Product: 'CURRENCY', Exchange: 'NSE', Segment: 'CDS', lotSize: 1000, spot: 89.4225, strikeStep: 0.25, priceDecimals: 4 },
  { Symbol: 'GOLD', Product: 'COMMODITY', Exchange: 'MCX', Segment: 'COM', lotSize: 100, spot: 128450, strikeStep: 500, priceDecimals: 2 },
  { Symbol: 'CRUDEOIL', Product: 'COMMODITY', Exchange: 'MCX', Segment: 'COM', lotSize: 100, spot: 5236, strikeStep: 50, priceDecimals: 2 },
];

const BRANCHES = [
  { BranchId: 'MUM001', Zone: 'West', dealers: ['DLR-MUM-01', 'DLR-MUM-02', 'DLR-MUM-03'] },
  { BranchId: 'MUM002', Zone: 'West', dealers: ['DLR-MUM-04', 'DLR-MUM-05'] },
  { BranchId: 'AHM001', Zone: 'West', dealers: ['DLR-AHM-01', 'DLR-AHM-02'] },
  { BranchId: 'JAI001', Zone: 'North', dealers: ['DLR-JAI-01', 'DLR-JAI-02'] },
  { BranchId: 'JAI002', Zone: 'North', dealers: ['DLR-JAI-03', 'DLR-JAI-04'] },
  { BranchId: 'JOD001', Zone: 'North', dealers: ['DLR-JOD-01', 'DLR-JOD-02'] },
  { BranchId: 'DEL001', Zone: 'North', dealers: ['DLR-DEL-01', 'DLR-DEL-02', 'DLR-DEL-03'] },
  { BranchId: 'BLR001', Zone: 'South', dealers: ['DLR-BLR-01', 'DLR-BLR-02'] },
  { BranchId: 'CHN001', Zone: 'South', dealers: ['DLR-CHN-01', 'DLR-CHN-02'] },
  { BranchId: 'HYD001', Zone: 'South', dealers: ['DLR-HYD-01', 'DLR-HYD-02'] },
  { BranchId: 'KOL001', Zone: 'East', dealers: ['DLR-KOL-01', 'DLR-KOL-02'] },
];

const FIRST_NAMES = ['Rajesh', 'Priya', 'Amit', 'Sunita', 'Vikram', 'Neha', 'Suresh', 'Kavita', 'Arjun', 'Meera', 'Rohit', 'Anjali', 'Manoj', 'Deepa', 'Sanjay', 'Pooja'];
const SURNAMES = ['Shah', 'Mehta', 'Agarwal', 'Iyer', 'Reddy', 'Singhania', 'Chatterjee', 'Joshi', 'Rathore', 'Patel', 'Nair', 'Gupta'];
const REMARKS = ['Hedge against cash holding', 'Rolled from previous expiry', 'Client call order', 'Algo slice'];

const TRADE_DATE = '2026-12-24';
const NEAR_EXPIRY = { code: '26DEC', date: '2026-12-29' };
const NEXT_EXPIRY = { code: '27JAN', date: '2027-01-25' };
const MARKET_OPEN_SECONDS = 9 * 3600 + 15 * 60;
const MARKET_CLOSE_SECONDS = 15 * 3600 + 29 * 60 + 59;

/** Small deterministic PRNG so the dataset is identical on every load. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface ScriptSpec {
  SCRIPT: string;
  InstrumentType: 'FUT' | 'OPT';
  ExpiryDate: string;
  StrikePrice: number | null;
  OptionType: 'CE' | 'PE' | null;
  LTP: number;
  SPAN_DELTA: number;
}

function formatClock(totalSeconds: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor((totalSeconds % 3600) / 60))}:${pad(totalSeconds % 60)}`;
}

export function generateMockPositionRecords(clientCount = 18, seed = 20261224): ApiRecord[] {
  const random = mulberry32(seed);
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const sample = <T,>(items: readonly T[], count: number): T[] => {
    const pool = [...items];
    const chosen: T[] = [];
    while (chosen.length < count && pool.length > 0) {
      chosen.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    }
    return chosen;
  };

  // Market data is per script, so it is built once and shared by every client.
  const scriptsBySymbol = new Map<string, ScriptSpec[]>();
  for (const spec of SYMBOLS) {
    const atm = roundTo(Math.round(spec.spot / spec.strikeStep) * spec.strikeStep, 2);
    const callStrike = roundTo(atm + spec.strikeStep * 2, 2);
    const putStrike = roundTo(atm - spec.strikeStep * 2, 2);
    const premium = () => roundTo(spec.spot * (0.006 + random() * 0.012), spec.priceDecimals);
    scriptsBySymbol.set(spec.Symbol, [
      { SCRIPT: `${spec.Symbol}${NEAR_EXPIRY.code}FUT`, InstrumentType: 'FUT', ExpiryDate: NEAR_EXPIRY.date, StrikePrice: null, OptionType: null, LTP: roundTo(spec.spot * 1.0012, spec.priceDecimals), SPAN_DELTA: 1 },
      { SCRIPT: `${spec.Symbol}${NEXT_EXPIRY.code}FUT`, InstrumentType: 'FUT', ExpiryDate: NEXT_EXPIRY.date, StrikePrice: null, OptionType: null, LTP: roundTo(spec.spot * 1.0068, spec.priceDecimals), SPAN_DELTA: 1 },
      { SCRIPT: `${spec.Symbol}${NEAR_EXPIRY.code}${callStrike}CE`, InstrumentType: 'OPT', ExpiryDate: NEAR_EXPIRY.date, StrikePrice: callStrike, OptionType: 'CE', LTP: premium(), SPAN_DELTA: roundTo(0.32 + random() * 0.3, 2) },
      { SCRIPT: `${spec.Symbol}${NEAR_EXPIRY.code}${putStrike}PE`, InstrumentType: 'OPT', ExpiryDate: NEAR_EXPIRY.date, StrikePrice: putStrike, OptionType: 'PE', LTP: premium(), SPAN_DELTA: roundTo(-(0.32 + random() * 0.3), 2) },
    ]);
  }

  const records: ApiRecord[] = [];
  const usedClientIds = new Set<string>();
  let tradeSequence = 80_014_500;
  let orderSequence = 45_210_000;

  for (let c = 0; c < clientCount; c += 1) {
    const branch = BRANCHES[c % BRANCHES.length];
    const surname = pick(SURNAMES);
    let ClientID = '';
    do {
      ClientID = `${branch.BranchId.slice(0, 3)}${int(10000, 99999)}`;
    } while (usedClientIds.has(ClientID));
    usedClientIds.add(ClientID);
    const NAME = `${pick(FIRST_NAMES)} ${surname}`;
    const FAMILY = `FAM-${surname.toUpperCase()}`;

    for (const spec of sample(SYMBOLS, int(2, 4))) {
      const scripts = scriptsBySymbol.get(spec.Symbol) ?? [];
      const pending: ApiRecord[] = [];
      let clientSymbolEod = 0;

      for (const DEALERID of sample(branch.dealers, int(1, branch.dealers.length))) {
        for (const script of sample(scripts, int(1, 3))) {
          // Position-level values: identical on every trade row of this dealer + script.
          const BASE_POS = random() < 0.25 ? 0 : int(-8, 8) * spec.lotSize;
          const trades = Array.from({ length: int(1, 5) }, () => ({
            side: random() < 0.55 ? ('B' as const) : ('S' as const),
            qty: int(1, 6) * spec.lotSize,
          }));
          const net = trades.reduce((sum, t) => sum + (t.side === 'B' ? t.qty : -t.qty), 0);
          const CF_POSN = BASE_POS + net;
          const FutEqBasePosition = roundTo(BASE_POS * script.SPAN_DELTA, 0);
          const FutEqEODPosition = roundTo(CF_POSN * script.SPAN_DELTA, 0);
          clientSymbolEod += FutEqEODPosition;

          let clock = MARKET_OPEN_SECONDS + int(0, 3600);
          for (const trade of trades) {
            clock = Math.min(clock + int(45, 2400), MARKET_CLOSE_SECONDS);
            tradeSequence += int(1, 9);
            orderSequence += int(1, 97);
            const record: ApiRecord = {
              ClientID,
              Symbol: spec.Symbol,
              NAME,
              DEALERID,
              SCRIPT: script.SCRIPT,
              Zone: branch.Zone,
              BranchId: branch.BranchId,
              FAMILY,
              Product: spec.Product,
              FutEqBasePosition,
              FutEqEODPosition,
              IntradayBuyQty: trade.side === 'B' ? trade.qty : 0,
              IntradaySellQty: trade.side === 'S' ? trade.qty : 0,
              BASE_POS,
              CF_POSN,
              LTP: script.LTP,
              SPOT: spec.spot,
              SPAN_DELTA: script.SPAN_DELTA,
              NewQty: trade.side === 'B' ? trade.qty : -trade.qty,
              NewCurrentFutEqOI: Math.abs(FutEqEODPosition),
              ViolationFlag: false,
              ViolationQty: 0,
              PENALTY: 0,
              TradeDate: TRADE_DATE,
              Exchange: spec.Exchange,
              Segment: spec.Segment,
              OrderId: `13000000${orderSequence}`,
              TradeId: String(tradeSequence),
              TradePrice: roundTo(script.LTP * (0.996 + random() * 0.008), spec.priceDecimals),
              TradeQty: trade.qty,
              Side: trade.side,
              TradeTime: formatClock(clock),
              InstrumentType: script.InstrumentType,
              ExpiryDate: script.ExpiryDate,
              StrikePrice: script.StrikePrice,
              OptionType: script.OptionType,
              LotSize: spec.lotSize,
            };
            // Optional field: present on some records only, to exercise Level 3.
            if (random() < 0.2) record.Remarks = pick(REMARKS);
            pending.push(record);
          }
        }
      }

      // Simulated backend surveillance result for this client + symbol.
      // Synthetic numbers only — NOT the real violation / penalty rule.
      const limit = int(5, 16) * spec.lotSize;
      const ViolationQty = Math.max(0, Math.abs(clientSymbolEod) - limit);
      const ViolationFlag = ViolationQty > 0;
      const PENALTY = ViolationFlag ? roundTo(ViolationQty * spec.spot * 0.0005, 2) : 0;
      for (const record of pending) {
        record.ViolationFlag = ViolationFlag;
        record.ViolationQty = ViolationQty;
        record.PENALTY = PENALTY;
        records.push(record);
      }
    }
  }

  // The same trade delivered twice, as a real feed occasionally does.
  // The processor must keep only one of them.
  if (records.length > 6) records.push({ ...records[6] });

  return records;
}

export interface MockPositionApiOptions {
  delayMs?: number;
  scenario?: 'data' | 'error' | 'empty';
  clientCount?: number;
}

function optionsFromUrl(): MockPositionApiOptions {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const scenario = params.get('mock');
  const clients = Number(params.get('mockClients'));
  return {
    scenario: scenario === 'error' || scenario === 'empty' ? scenario : 'data',
    clientCount: Number.isInteger(clients) && clients > 0 ? clients : undefined,
  };
}

/** Same signature as the real service: one call, one complete response. */
export function fetchMockPositions(options: MockPositionApiOptions = {}): Promise<ApiRecord[]> {
  const { delayMs = 650, scenario = 'data', clientCount } = { ...optionsFromUrl(), ...options };
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (scenario === 'error') {
        reject(new Error('Position service is unavailable (HTTP 503).'));
      } else if (scenario === 'empty') {
        resolve([]);
      } else {
        resolve(generateMockPositionRecords(clientCount));
      }
    }, delayMs);
  });
}
