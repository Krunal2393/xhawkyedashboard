/**
 * Demo data in exactly the shape GET /api/mwpl-ban-report returns: one flat
 * array of base-position records and trade / position records.
 *
 * Used only when the mock is switched on (see positionApi.ts). The real sample
 * database currently has no trades in banned scrips, so this is the way to see
 * violations, penalties and busy drill-downs on screen.
 *
 * Everything here simulates the DATABASE. Quantities, prices and deltas are
 * synthetic. Violations and penalties are NOT generated here — they come out
 * of the same frontend rules that run on live data.
 *
 * Generated from a fixed seed, so every load returns identical records.
 *
 * URL switches:
 *   ?mock=error        the request fails
 *   ?mock=empty        the request succeeds with no records
 *   ?mockClients=2000  number of clients to generate (default 16)
 */
import type { ApiRecord } from '../types/position.types';
import { roundTo } from '../utils/positionCalculations';

interface ScripSpec {
  Symbol: string;
  lotSize: number;
  spot: number;
  strikeStep: number;
}

/** Scrips "in the ban period" for the demo. */
const BANNED_SCRIPS: ScripSpec[] = [
  { Symbol: 'SAIL', lotSize: 4700, spot: 154.46, strikeStep: 5 },
  { Symbol: 'MANAPPURAM', lotSize: 3000, spot: 278.3, strikeStep: 5 },
  { Symbol: 'AMBUJACEM', lotSize: 1050, spot: 326.95, strikeStep: 10 },
  { Symbol: 'KAYNES', lotSize: 100, spot: 2812.5, strikeStep: 50 },
  { Symbol: 'RBLBANK', lotSize: 3175, spot: 301.15, strikeStep: 5 },
  { Symbol: 'SAMMAANCAP', lotSize: 4300, spot: 148.2, strikeStep: 2.5 },
];

const TRADING_MEMBER = '90372';
const CLEARING_MEMBER = 'M70117';
const DEALERS = ['JVSS02', 'JVSS04', 'JVSS07', 'JVGC04', 'JVGC08', 'JVST024', 'JVST029', 'JVRK04', 'JVN02', 'SPSS02'];
const CLIENT_PREFIXES = ['M', 'J', 'N', 'D', 'K', 'R', 'S'];

const EXPIRY = '2026-12-29 00:00:00';
const EXPIRY_LABEL = '29Dec2026';
const BASE_DATE = '2026-12-21';
const TRADE_DAY = '2026-12-24';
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

interface ContractSpec {
  SCRIPT: string;
  InstrumentType: 'FUTSTK' | 'OPTSTK';
  StrikePrice: number;
  OptionType: 'CE' | 'PE' | null;
  LTP: number;
  SPAN_DELTA: number;
  xToken: number;
}

function formatClock(totalSeconds: number): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(totalSeconds / 3600))}:${pad(Math.floor((totalSeconds % 3600) / 60))}:${pad(totalSeconds % 60)}`;
}

export function generateMockPositionRecords(clientCount = 16, seed = 20261224): ApiRecord[] {
  const random = mulberry32(seed);
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const sample = <T,>(items: readonly T[], count: number): T[] => {
    const pool = [...items];
    const chosen: T[] = [];
    while (chosen.length < count && pool.length > 0) {
      chosen.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    }
    return chosen;
  };

  // Contract master: built once, shared by every client.
  let token = 58_880;
  const contractsBySymbol = new Map<string, ContractSpec[]>();
  for (const scrip of BANNED_SCRIPS) {
    const atm = roundTo(Math.round(scrip.spot / scrip.strikeStep) * scrip.strikeStep, 2);
    const call = roundTo(atm + scrip.strikeStep, 2);
    const put = roundTo(atm - scrip.strikeStep, 2);
    const premium = () => roundTo(scrip.spot * (0.008 + random() * 0.02), 2);
    contractsBySymbol.set(scrip.Symbol, [
      { SCRIPT: `${scrip.Symbol} ${EXPIRY_LABEL} FUTURES`, InstrumentType: 'FUTSTK', StrikePrice: 0, OptionType: null, LTP: roundTo(scrip.spot * 1.0015, 2), SPAN_DELTA: 1, xToken: (token += 7) },
      { SCRIPT: `${scrip.Symbol} ${EXPIRY_LABEL} ${call} CE`, InstrumentType: 'OPTSTK', StrikePrice: call, OptionType: 'CE', LTP: premium(), SPAN_DELTA: roundTo(0.3 + random() * 0.3, 2), xToken: (token += 7) },
      { SCRIPT: `${scrip.Symbol} ${EXPIRY_LABEL} ${put} PE`, InstrumentType: 'OPTSTK', StrikePrice: put, OptionType: 'PE', LTP: premium(), SPAN_DELTA: roundTo(-(0.3 + random() * 0.3), 2), xToken: (token += 7) },
    ]);
  }

  // Client 0 is the proprietary account (client code = trading member code).
  const clients: string[] = [TRADING_MEMBER];
  const used = new Set(clients);
  while (clients.length < clientCount) {
    const code = `${CLIENT_PREFIXES[int(0, CLIENT_PREFIXES.length - 1)]}${String(int(1, clientCount * 4 + 60)).padStart(3, '0')}`;
    if (!used.has(code)) {
      used.add(code);
      clients.push(code);
    }
  }

  const records: ApiRecord[] = [];
  let baseId = 0;
  let tradeId = 0;
  let orderNo = 181_543_700;
  let tradeNo = 3_710_700;

  for (const ClientID of clients) {
    const isPro = ClientID === TRADING_MEMBER;
    const NAME = isPro ? 'PRO' : ClientID;
    const BranchId = isPro ? 'PRO' : 'CLIENT';
    const size = isPro ? 6 : 1; // the house carries far larger positions
    const scrips = isPro ? BANNED_SCRIPS : sample(BANNED_SCRIPS, int(1, 3));

    for (const scrip of scrips) {
      const contracts = contractsBySymbol.get(scrip.Symbol) ?? [];
      for (const contract of sample(contracts, int(1, isPro ? 3 : 2))) {
        const common = {
          ClientID,
          Symbol: scrip.Symbol,
          NAME,
          SCRIPT: contract.SCRIPT,
          Zone: '',
          BranchId,
          Product: '',
          LTP: contract.LTP,
          SPOT: scrip.spot,
          SPAN_DELTA: contract.SPAN_DELTA,
          TMCode: TRADING_MEMBER,
          InstrumentType: contract.InstrumentType,
          Expiry: EXPIRY,
          StrikePrice: contract.StrikePrice,
          OptionType: contract.OptionType,
          xToken: contract.xToken,
        };

        // Position when the scrip entered the ban (MWPLBASEPOS02).
        const baseQty = random() < 0.15 ? 0 : int(-6, 10) * size * scrip.lotSize;
        if (baseQty !== 0) {
          records.push({
            RecordId: `B${(baseId += 1)}`,
            RecordSource: 'BASE',
            ...common,
            DEALERID: null,
            BaseQty: baseQty,
            IntradayBuyQty: 0,
            IntradaySellQty: 0,
            PositionQty: 0,
            BaseDate: BASE_DATE,
            ClearingMemberCode: CLEARING_MEMBER,
          });
          // Opening position carried into today (ClientPositionDaily, type BD).
          records.push({
            RecordId: `T${(tradeId += 1)}`,
            RecordSource: 'TRADE',
            ...common,
            DEALERID: null,
            BaseQty: 0,
            IntradayBuyQty: 0,
            IntradaySellQty: 0,
            PositionQty: baseQty,
            PositionType: 'BD',
            DealerBranchId: null,
            BuySell: 0,
            TradeQty: 0,
            TrdPrice: 0,
            BOD: baseQty,
            OrderNo: null,
            TradeNo: null,
            TrdTime: null,
            DataDt: `${TRADE_DAY} 08:45:00.000`,
          });
        }

        // Today's trades. Most clients trade lightly or not at all in a banned scrip.
        if (random() < 0.3) continue;
        // Reducing trades are allowed; some dealers add to the position, which is the violation.
        const reducing = random() < 0.55;
        const reduceSide = baseQty >= 0 ? 2 : 1;
        for (const dealer of sample(DEALERS, isPro ? int(2, 4) : 1)) {
          let clock = MARKET_OPEN_SECONDS + int(0, 5400);
          for (let i = int(1, isPro ? 6 : 3); i > 0; i -= 1) {
            const BuySell = random() < (reducing ? 0.85 : 0.2) ? reduceSide : 3 - reduceSide;
            const TradeQty = int(1, 3) * scrip.lotSize;
            clock = Math.min(clock + int(40, 2400), MARKET_CLOSE_SECONDS);
            orderNo += int(1, 90);
            tradeNo += int(1, 9);
            const record: ApiRecord = {
              RecordId: `T${(tradeId += 1)}`,
              RecordSource: 'TRADE',
              ...common,
              DEALERID: dealer,
              BaseQty: 0,
              IntradayBuyQty: BuySell === 1 ? TradeQty : 0,
              IntradaySellQty: BuySell === 2 ? TradeQty : 0,
              PositionQty: BuySell === 1 ? TradeQty : -TradeQty,
              PositionType: 'TD',
              DealerBranchId: dealer.slice(0, 4),
              BuySell,
              TradeQty,
              TrdPrice: roundTo(contract.LTP * (0.995 + random() * 0.01), 2),
              BOD: 0,
              OrderNo: `1300000${orderNo}`,
              TradeNo: String(tradeNo),
              TrdTime: `${TRADE_DAY} ${formatClock(clock)}.000`,
              DataDt: `${TRADE_DAY} 16:32:48.723`,
            };
            // Optional field: present on some records only, to exercise Level 3.
            if (random() < 0.15) record.Remarks = 'Square-off instruction from RMS';
            records.push(record);
          }
        }
      }
    }
  }

  // The same row delivered twice, as a feed occasionally does.
  // The processor must keep only one of them.
  const firstTrade = records.find((record) => record.PositionType === 'TD');
  if (firstTrade) records.push({ ...firstTrade });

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

/** Same contract as the live service: one call, one complete response. */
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
