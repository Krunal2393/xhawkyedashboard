// DEMO reference data — for showing the screens before the real tables arrive.
//
//   npm run db:demo               fill what is missing
//   npm run db:demo -- --remove   take every demo value out again
//
// The reports need reference tables the back-end has not supplied yet (prices,
// margin, ledger, client names). This script fills them IN THE DATABASE, so the
// stored procedures and the screens run exactly as they will with real data —
// nothing is faked in the front end.
//
// The values are not random. Each one is worked out from the data that WAS
// supplied, so the screens are consistent with each other:
//
//   ScripMaster.LastRate   last traded price of the contract in ClientPositionDaily;
//                          if it did not trade: the SPAN premium (options), else
//                          the carried-forward rate of the position (Type 'F')
//   ScripMaster.FutRate    price of the underlying = LastRate of its nearest
//                          future; else its cash scrip; else put-call parity
//                          (strike + call - put) on its nearest SPAN option expiry
//   SpanExposureMgnDW      per client + scrip: span 9 % and exposure 3.5 % of
//                          |net quantity| x underlying price, for futures and
//                          short options (a long option needs no margin)
//   SpanExposureMgnDWPeak  the same margin, 5-25 % higher (peak of the day)
//   LedgerBalances         1.1 to 2.4 times the client's margin, plus 50,000
//   Equity trades          (Type TN/TB/DC) arrive without DealerID and BranchId, and
//                          a third of them with WareHouseCode 1; the reports skip
//                          such rows. DealerID is set to the row's ClientCode, the
//                          branch to one of the existing branches, the code to 2
//   DemoClientInfo         family, zone and deposit per client (Scenario screen)
//   ClientName             an invented name per client id
//
// The percentages and the ledger rule are ASSUMPTIONS made for the demo, not
// exchange figures. A table that already holds data is never touched, and what
// was filled is recorded in DemoData so the API can say "demo data" and so
// --remove takes out exactly that and nothing else.
import mysql from 'mysql2/promise';
import { dbConfig, describeTarget } from './config.mjs';

const remove = process.argv.includes('--remove');

const SPAN_RATE = 0.09;
const EXPOSURE_RATE = 0.035;

const FIRST_NAMES = ['Amit', 'Bhavna', 'Chirag', 'Deepa', 'Esha', 'Farhan', 'Gaurav', 'Hetal', 'Ishaan', 'Jignesh', 'Kavita', 'Lalit',
  'Meera', 'Nilesh', 'Ojas', 'Pooja', 'Rakesh', 'Sneha', 'Tushar', 'Urvi', 'Vivek', 'Yash', 'Zeel', 'Anjali', 'Bharat', 'Komal'];
const LAST_NAMES = ['Shah', 'Patel', 'Mehta', 'Desai', 'Joshi', 'Trivedi', 'Parikh', 'Gandhi', 'Vora', 'Doshi', 'Kothari', 'Sanghvi',
  'Thakkar', 'Bhatt', 'Dave', 'Modi', 'Soni', 'Pandya', 'Rana', 'Chauhan'];

/**
 * Net quantity per client + contract from ClientPositionDaily. The pledge table
 * is left out: its BOD is 1 on every row, so it carries no quantity.
 */
const NET_POSITIONS = `
  SELECT NULLIF(DealerID, '') AS DealerID, ClientCode, ScripCodeNse, IFNULL(Series, '') AS Series, xToken,
         SUM(IFNULL(BOD, 0) + CASE BuySell WHEN 1 THEN IFNULL(TradeQty, 0) WHEN 2 THEN -IFNULL(TradeQty, 0) ELSE 0 END) AS NetQty
  FROM ClientPositionDaily
  WHERE AZCat = 'F' AND xToken IS NOT NULL
  GROUP BY NULLIF(DealerID, ''), ClientCode, ScripCodeNse, IFNULL(Series, ''), xToken`;

async function count(connection, sql) {
  const [[row]] = await connection.query(sql);
  return Number(Object.values(row)[0]);
}

async function mark(connection, item, detail) {
  await connection.query('REPLACE INTO DemoData (Item, Detail) VALUES (?, ?)', [item, detail]);
  console.log(`  ${item}: ${detail}`);
}

async function seedPrices(connection) {
  if ((await count(connection, 'SELECT COUNT(*) FROM ScripMaster WHERE LastRate IS NOT NULL AND LastRate <> 0')) > 0) {
    console.log('  prices: ScripMaster already has prices — left as is');
    return;
  }
  await connection.query('DROP TEMPORARY TABLE IF EXISTS demo_price');
  await connection.query('CREATE TEMPORARY TABLE demo_price (token INT PRIMARY KEY, price DECIMAL(20,4) NOT NULL, source VARCHAR(12) NOT NULL)');
  // 1. the last trade of the contract
  await connection.query(
    `INSERT INTO demo_price
     SELECT xToken, TrdPrice, 'trade' FROM (
       SELECT xToken, TrdPrice, ROW_NUMBER() OVER (PARTITION BY xToken ORDER BY COALESCE(TrdTime, OrderTime, DataDt) DESC, Id DESC) AS rn
       FROM ClientPositionDaily WHERE TrdPrice > 0 AND xToken IS NOT NULL
     ) AS trades WHERE rn = 1`,
  );
  // 2. not traded: the premium SPAN has for the option
  await connection.query(
    "INSERT IGNORE INTO demo_price SELECT XTOKEN, MAX(Premium), 'span' FROM SpanOptions WHERE Premium > 0 AND XTOKEN IS NOT NULL GROUP BY XTOKEN",
  );
  // 3. else the rate the position was carried forward at. Only ClientPositionDaily:
  //    in clientpositiondaily_pledge the Rate column holds an amount (it equals Amount
  //    on every row, with BOD = 1), not a price.
  await connection.query(
    `INSERT IGNORE INTO demo_price
     SELECT xToken, MAX(Rate), 'carry' FROM ClientPositionDaily
     WHERE Rate > 0 AND xToken IS NOT NULL AND \`Type\` = 'F' GROUP BY xToken`,
  );
  const [result] = await connection.query('UPDATE ScripMaster S JOIN demo_price P ON P.token = S.ScripCode SET S.LastRate = P.price');
  const [sources] = await connection.query(
    'SELECT P.source, COUNT(*) AS n FROM ScripMaster S JOIN demo_price P ON P.token = S.ScripCode GROUP BY P.source ORDER BY n DESC',
  );
  const left = await count(connection, 'SELECT COUNT(*) FROM ScripMaster WHERE LastRate IS NULL');
  await mark(
    connection,
    'prices',
    `${result.affectedRows} contracts priced (${sources.map((s) => `${s.n} ${s.source}`).join(', ')}); ${left} have no price in the supplied data`,
  );
}

async function seedUnderlyingPrices(connection) {
  if ((await count(connection, 'SELECT COUNT(*) FROM ScripMaster WHERE FutRate IS NOT NULL AND FutRate <> 0')) > 0) {
    console.log('  underlyingPrices: ScripMaster already has underlying prices — left as is');
    return;
  }
  // What each derivative token is: symbol, option type, expiry, strike.
  const [contracts] = await connection.query(
    `SELECT I.token, I.symbol, I.series, I.expiry, I.strike, S.LastRate AS price
     FROM (
       SELECT xToken AS token, MIN(ScripCodeNse) AS symbol, MIN(IFNULL(Series, '')) AS series, MIN(Expiry) AS expiry, MIN(StrikePrice) AS strike
       FROM (
         SELECT xToken, ScripCodeNse, Series, Expiry, StrikePrice FROM ClientPositionDaily WHERE AZCat = 'F'
         UNION ALL
         SELECT xToken, ScripCodeNse, Series, Expiry, StrikePrice FROM clientpositiondaily_pledge WHERE AZCat = 'F'
         UNION ALL
         SELECT xtoken, SYMBOL, CASE WHEN OPTION_TYPE IN ('CE', 'PE') THEN OPTION_TYPE ELSE '' END, EXPIRY_DATE, STRIKE_PRICE FROM MWPLBASEPOS02
       ) AS seen
       WHERE xToken IS NOT NULL GROUP BY xToken
     ) AS I
     JOIN ScripMaster S ON S.ScripCode = I.token
     WHERE S.LastRate > 0`,
  );
  const [cash] = await connection.query("SELECT `Name` AS symbol, MAX(LastRate) AS price FROM ScripMaster WHERE ExchType = 'C' AND LastRate > 0 GROUP BY `Name`");

  const bySymbol = new Map();
  for (const contract of contracts) {
    if (!bySymbol.has(contract.symbol)) bySymbol.set(contract.symbol, []);
    bySymbol.get(contract.symbol).push({ ...contract, price: Number(contract.price), strike: Number(contract.strike) });
  }
  const cashPrice = new Map(cash.map((row) => [row.symbol, Number(row.price)]));
  const expiryKey = (contract) => String(contract.expiry);

  // Put-call parity on the whole SPAN option chain: on the nearest expiry, at the
  // strike where call and put premium are closest (at the money),
  // spot = strike + call - put.
  const [pairs] = await connection.query(
    `SELECT C.PfCode AS symbol, C.Expiry AS expiry, C.StrikePrice AS strike, C.Premium AS callPrice, P.Premium AS putPrice
     FROM ( SELECT PfCode, Expiry, StrikePrice, MAX(Premium) AS Premium FROM SpanOptions WHERE OptionType = 'C' AND Premium > 0 GROUP BY PfCode, Expiry, StrikePrice ) AS C
     JOIN ( SELECT PfCode, Expiry, StrikePrice, MAX(Premium) AS Premium FROM SpanOptions WHERE OptionType = 'P' AND Premium > 0 GROUP BY PfCode, Expiry, StrikePrice ) AS P
       ON P.PfCode = C.PfCode AND P.Expiry = C.Expiry AND P.StrikePrice = C.StrikePrice
     ORDER BY C.PfCode, C.Expiry`,
  );
  const parity = new Map();
  for (const pair of pairs) {
    const current = parity.get(pair.symbol);
    const expiry = String(pair.expiry);
    if (current && current.expiry !== expiry) continue; // rows are in expiry order: keep the nearest only
    const gap = Math.abs(Number(pair.callPrice) - Number(pair.putPrice));
    if (!current || gap < current.gap) {
      parity.set(pair.symbol, { expiry, gap, spot: Number(pair.strike) + Number(pair.callPrice) - Number(pair.putPrice) });
    }
  }

  const prices = [];
  const sources = { future: 0, cash: 0, parity: 0 };
  let missing = 0;
  // Every underlying a ScripMaster row points at, not only the ones that have a priced contract.
  const [underlyings] = await connection.query('SELECT DISTINCT UnderLying AS symbol FROM ScripMaster WHERE UnderLying IS NOT NULL');
  for (const { symbol } of underlyings) {
    const list = bySymbol.get(symbol) ?? [];
    const futures = list.filter((c) => c.series === '').sort((a, b) => expiryKey(a).localeCompare(expiryKey(b)));
    if (futures.length > 0) {
      prices.push([symbol, futures[0].price]);
      sources.future += 1;
      continue;
    }
    if (cashPrice.has(symbol)) {
      prices.push([symbol, cashPrice.get(symbol)]);
      sources.cash += 1;
      continue;
    }
    // Put-call parity (see parityBySymbol below).
    const best = parity.get(symbol) ?? null;
    if (best && best.spot > 0) {
      prices.push([symbol, Math.round(best.spot * 100) / 100]);
      sources.parity += 1;
    } else {
      missing += 1;
    }
  }

  await connection.query('DROP TEMPORARY TABLE IF EXISTS demo_underlying');
  await connection.query('CREATE TEMPORARY TABLE demo_underlying (symbol VARCHAR(50) PRIMARY KEY, price DECIMAL(20,4) NOT NULL)');
  if (prices.length > 0) await connection.query('INSERT INTO demo_underlying (symbol, price) VALUES ?', [prices]);
  const [result] = await connection.query('UPDATE ScripMaster S JOIN demo_underlying U ON U.symbol = S.UnderLying SET S.FutRate = U.price');
  // A future that has no price yet (it did not trade and was not carried forward) is
  // marked at the price of its underlying.
  const [futures] = await connection.query(
    `UPDATE ScripMaster S
     JOIN ( SELECT DISTINCT xToken AS token FROM ClientPositionDaily WHERE AZCat = 'F' AND IFNULL(Series, '') = '' AND xToken IS NOT NULL
            UNION
            SELECT DISTINCT xToken FROM clientpositiondaily_pledge WHERE AZCat = 'F' AND IFNULL(Series, '') = '' AND xToken IS NOT NULL
            UNION
            SELECT DISTINCT xtoken FROM MWPLBASEPOS02 WHERE IFNULL(OPTION_TYPE, '') NOT IN ('CE', 'PE') AND xtoken IS NOT NULL ) AS F
       ON F.token = S.ScripCode
     SET S.LastRate = S.FutRate
     WHERE S.LastRate IS NULL AND S.FutRate > 0`,
  );
  console.log(`  prices: ${futures.affectedRows} futures without a price marked at their underlying price`);
  await mark(
    connection,
    'underlyingPrices',
    `${prices.length} underlyings priced (${sources.future} from their future, ${sources.cash} from the cash scrip, ${sources.parity} by put-call parity), ` +
      `${result.affectedRows} ScripMaster rows; ${missing} underlyings could not be priced`,
  );
}

async function seedMargin(connection) {
  if ((await count(connection, 'SELECT COUNT(*) FROM SpanExposureMgnDW')) > 0) {
    console.log('  margin: SpanExposureMgnDW already has rows — left as is');
    return;
  }
  // Futures and short options need margin; a long option is paid for in full.
  const marginLines = `
    SELECT P.DealerID, P.ClientCode, P.ScripCodeNse, ABS(P.NetQty) * S.FutRate AS Notional
    FROM (${NET_POSITIONS}) AS P
    JOIN ScripMaster S ON S.ScripCode = P.xToken
    WHERE S.FutRate > 0 AND P.NetQty <> 0 AND (P.Series = '' OR P.NetQty < 0)`;
  // Rows per trading client (the reports call it DealerID). Main, Position and Scenario read these.
  const [dealers] = await connection.query(
    `INSERT INTO SpanExposureMgnDW (ClientCode, DealerCode, ScripName, SpanMgn, ExposureMgn, AddExpMgn)
     SELECT DealerID, DealerID, ScripCodeNse, ROUND(SUM(Notional) * ?, 2), ROUND(SUM(Notional) * ?, 2), 0
     FROM (${marginLines}) AS M WHERE DealerID IS NOT NULL GROUP BY DealerID, ScripCodeNse`,
    [SPAN_RATE, EXPOSURE_RATE],
  );
  // Rows per clearing client code, without a dealer. Only the Underlying report reads these
  // (it is keyed by ClientCode); a NULL dealer keeps them out of the other three.
  const [clients] = await connection.query(
    `INSERT INTO SpanExposureMgnDW (ClientCode, DealerCode, ScripName, SpanMgn, ExposureMgn, AddExpMgn)
     SELECT ClientCode, NULL, ScripCodeNse, ROUND(SUM(Notional) * ?, 2), ROUND(SUM(Notional) * ?, 2), 0
     FROM (${marginLines}) AS M
     WHERE ClientCode IS NOT NULL AND ClientCode NOT IN (SELECT DealerCode FROM (SELECT DISTINCT DealerCode FROM SpanExposureMgnDW WHERE DealerCode IS NOT NULL) AS D)
     GROUP BY ClientCode, ScripCodeNse`,
    [SPAN_RATE, EXPOSURE_RATE],
  );
  await mark(
    connection,
    'margin',
    `${dealers.affectedRows} client + scrip rows and ${clients.affectedRows} client-code rows: span ${SPAN_RATE * 100} % + exposure ${(EXPOSURE_RATE * 100).toFixed(1)} % ` +
      'of |net qty| x underlying price, futures and short options (assumed rates)',
  );
}

async function seedPeak(connection) {
  if ((await count(connection, 'SELECT COUNT(*) FROM SpanExposureMgnDWPeak')) > 0) {
    console.log('  peak: SpanExposureMgnDWPeak already has rows — left as is');
    return;
  }
  const [result] = await connection.query(
    `INSERT INTO SpanExposureMgnDWPeak (ClientCode, DealerCode, PeakSpan, PeakExposure)
     SELECT DealerCode, DealerCode,
            ROUND(SUM(SpanMgn) * (1.05 + (CRC32(DealerCode) % 21) / 100), 2),
            ROUND(SUM(ExposureMgn) * (1.05 + (CRC32(DealerCode) % 21) / 100), 2)
     FROM SpanExposureMgnDW WHERE DealerCode IS NOT NULL GROUP BY DealerCode`,
  );
  await mark(connection, 'peak', `${result.affectedRows} clients: the margin above, 5-25 % higher (assumed)`);
}

async function seedLedger(connection) {
  if ((await count(connection, 'SELECT COUNT(*) FROM LedgerBalances')) > 0) {
    console.log('  ledger: LedgerBalances already has rows — left as is');
    return;
  }
  const [result] = await connection.query(
    `INSERT INTO LedgerBalances (ClientCode, LedBal)
     SELECT C.DealerID, ROUND((IFNULL(M.Margin, 0) * (1.1 + (CRC32(C.DealerID) % 131) / 100) + 50000) / 1000) * 1000
     FROM (
       SELECT DISTINCT DealerID FROM ClientPositionDaily WHERE DealerID <> ''
       UNION
       SELECT DISTINCT DealerID FROM clientpositiondaily_pledge WHERE DealerID <> ''
     ) AS C
     LEFT JOIN ( SELECT DealerCode, SUM(SpanMgn + ExposureMgn) AS Margin FROM SpanExposureMgnDW WHERE DealerCode IS NOT NULL GROUP BY DealerCode ) AS M
            ON M.DealerCode = C.DealerID`,
  );
  await mark(connection, 'ledger', `${result.affectedRows} clients: 1.1 to 2.4 times their margin, plus 50,000 (assumed)`);
}

/** Equity trades come with no DealerID, so every report leaves them out. The client code stands in for it. */
async function seedEquityDealers(connection) {
  const equity = "`Type` IN ('TN','TB','DC')";
  if (await count(connection, `SELECT COUNT(*) FROM ClientPositionDaily WHERE ${equity} AND DealerID IS NOT NULL`)) {
    console.log('  Equity DealerID: already has data — left as it is.');
    return;
  }
  const [result] = await connection.query(`UPDATE ClientPositionDaily SET DealerID = ClientCode WHERE ${equity} AND DealerID IS NULL AND ClientCode <> ''`);
  if (result.affectedRows === 0) return;
  console.log(`  Equity DealerID: ${result.affectedRows} equity rows given their client code as dealer id.`);
  await mark(connection, 'equityDealers', `${result.affectedRows} equity rows: DealerID set to ClientCode`);
}

/** The reports read only WareHouseCode 2. Equity rows that carry 1 are moved to 2; their Ids are kept so --remove can undo it. */
async function seedEquityWarehouse(connection) {
  if ((await count(connection, 'SELECT COUNT(*) FROM DemoWarehouseRows')) > 0) return;
  const [result] = await connection.query(
    "INSERT INTO DemoWarehouseRows (Id) SELECT Id FROM ClientPositionDaily WHERE `Type` IN ('TN','TB','DC') AND WareHouseCode = '1'",
  );
  if (result.affectedRows === 0) return;
  await connection.query("UPDATE ClientPositionDaily C JOIN DemoWarehouseRows W ON W.Id = C.Id SET C.WareHouseCode = '2'");
  await mark(connection, 'equityWarehouse', `${result.affectedRows} equity rows: WareHouseCode changed from 1 to 2`);
}

/** Equity rows have no branch. Each equity client is put in one of the branches the derivative clients use. */
async function seedEquityBranches(connection) {
  const equity = "`Type` IN ('TN','TB','DC')";
  if (await count(connection, `SELECT COUNT(*) FROM ClientPositionDaily WHERE ${equity} AND BranchId IS NOT NULL`)) {
    console.log('  Equity BranchId: already has data — left as it is.');
    return;
  }
  const [branches] = await connection.query("SELECT DISTINCT BranchId FROM ClientPositionDaily WHERE BranchId <> '' ORDER BY 1");
  if (branches.length === 0) return;
  const [clients] = await connection.query(`SELECT DISTINCT ClientCode FROM ClientPositionDaily WHERE ${equity} AND ClientCode <> '' ORDER BY 1`);
  let rows = 0;
  for (const [index, { ClientCode }] of clients.entries()) {
    const [result] = await connection.query(`UPDATE ClientPositionDaily SET BranchId = ? WHERE ${equity} AND ClientCode = ?`, [
      branches[index % branches.length].BranchId,
      ClientCode,
    ]);
    rows += result.affectedRows;
  }
  if (rows > 0) await mark(connection, 'equityBranches', `${clients.length} equity clients spread over ${branches.length} existing branches`);
}

const ZONES = ['West', 'North', 'South', 'East', 'Central'];

/** Family, zone and deposit for the Scenario screen: nothing supplied holds them, so all three are invented. */
async function seedClientInfo(connection) {
  if ((await count(connection, 'SELECT COUNT(*) FROM DemoClientInfo')) > 0) return;
  const [clients] = await connection.query(
    `SELECT DealerID, MAX(BranchId) AS BranchId, MAX(ClientName) AS ClientName FROM (
       SELECT DealerID, BranchId, ClientName FROM ClientPositionDaily WHERE DealerID <> ''
       UNION ALL
       SELECT DealerID, BranchId, ClientName FROM clientpositiondaily_pledge WHERE DealerID <> ''
     ) AS C GROUP BY DealerID ORDER BY 1`,
  );
  if (clients.length === 0) return;
  const branchIds = [...new Set(clients.map((client) => client.BranchId ?? ''))].sort();
  const rows = clients.map(({ DealerID, BranchId, ClientName }, index) => [
    DealerID,
    // The family is the client's (invented) surname; one zone per branch; deposit in steps of 25,000.
    `${String(ClientName ?? '').split(' ').pop() || LAST_NAMES[index % LAST_NAMES.length]} Family`,
    ZONES[branchIds.indexOf(BranchId ?? '') % ZONES.length],
    100000 + ((index * 37) % 20) * 25000,
  ]);
  await connection.query('INSERT INTO DemoClientInfo (ClientCode, Family, Zone, Deposit) VALUES ?', [rows]);
  await mark(connection, 'clientInfo', `${rows.length} clients given an invented family, zone and deposit`);
}

async function seedNames(connection) {
  const named =
    (await count(connection, 'SELECT COUNT(*) FROM ClientPositionDaily WHERE ClientName IS NOT NULL')) +
    (await count(connection, 'SELECT COUNT(*) FROM clientpositiondaily_pledge WHERE ClientName IS NOT NULL'));
  if (named > 0) {
    console.log('  names: the position tables already have client names — left as is');
    return;
  }
  const [clients] = await connection.query(
    `SELECT DISTINCT DealerID FROM ClientPositionDaily WHERE DealerID <> ''
     UNION
     SELECT DISTINCT DealerID FROM clientpositiondaily_pledge WHERE DealerID <> ''
     ORDER BY 1`,
  );
  if (clients.length === 0) return;
  // One invented name per client id, the same on every run.
  const names = clients.map(({ DealerID }, index) => [
    DealerID,
    `${FIRST_NAMES[(index * 7) % FIRST_NAMES.length]} ${LAST_NAMES[(index * 3 + Math.floor(index / LAST_NAMES.length)) % LAST_NAMES.length]}`,
  ]);
  await connection.query('DROP TEMPORARY TABLE IF EXISTS demo_name');
  await connection.query('CREATE TEMPORARY TABLE demo_name (DealerID VARCHAR(20) PRIMARY KEY, ClientName VARCHAR(100) NOT NULL)');
  await connection.query('INSERT INTO demo_name (DealerID, ClientName) VALUES ?', [names]);
  for (const table of ['ClientPositionDaily', 'clientpositiondaily_pledge']) {
    await connection.query(`UPDATE \`${table}\` C JOIN demo_name N ON N.DealerID = C.DealerID SET C.ClientName = N.ClientName`);
  }
  await mark(connection, 'names', `${names.length} clients given an invented name`);
}

/** Takes out exactly what a previous run recorded. */
async function removeDemo(connection) {
  const [items] = await connection.query('SELECT Item FROM DemoData');
  const present = new Set(items.map((row) => row.Item));
  if (present.size === 0) {
    console.log('  No demo data is recorded — nothing to remove.');
    return;
  }
  const steps = [
    ['clientInfo', ['DELETE FROM DemoClientInfo']],
    ['equityBranches', ["UPDATE ClientPositionDaily SET BranchId = NULL WHERE `Type` IN ('TN','TB','DC')"]],
    ['equityWarehouse', ["UPDATE ClientPositionDaily C JOIN DemoWarehouseRows W ON W.Id = C.Id SET C.WareHouseCode = '1'", 'DELETE FROM DemoWarehouseRows']],
    ['equityDealers', ["UPDATE ClientPositionDaily SET DealerID = NULL WHERE `Type` IN ('TN','TB','DC') AND DealerID = ClientCode"]],
    ['names', ['UPDATE ClientPositionDaily SET ClientName = NULL WHERE ClientName IS NOT NULL', 'UPDATE clientpositiondaily_pledge SET ClientName = NULL WHERE ClientName IS NOT NULL']],
    ['ledger', ['DELETE FROM LedgerBalances']],
    ['peak', ['DELETE FROM SpanExposureMgnDWPeak']],
    ['margin', ['DELETE FROM SpanExposureMgnDW']],
    ['underlyingPrices', ['UPDATE ScripMaster SET FutRate = NULL WHERE FutRate IS NOT NULL']],
    ['prices', ['UPDATE ScripMaster SET LastRate = NULL WHERE LastRate IS NOT NULL']],
  ];
  for (const [item, statements] of steps) {
    if (!present.has(item)) continue;
    for (const sql of statements) await connection.query(sql);
    await connection.query('DELETE FROM DemoData WHERE Item = ?', [item]);
    console.log(`  ${item}: removed`);
  }
}

const connection = await mysql.createConnection(dbConfig);
try {
  await connection.query(
    `CREATE TABLE IF NOT EXISTS DemoData (
       Item      VARCHAR(30)  NOT NULL PRIMARY KEY,
       Detail    VARCHAR(400) NOT NULL,
       CreatedAt DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
     )`,
  );
  await connection.query('CREATE TABLE IF NOT EXISTS DemoWarehouseRows (Id BIGINT UNSIGNED NOT NULL PRIMARY KEY)');
  await connection.query(
    `CREATE TABLE IF NOT EXISTS DemoClientInfo (
       ClientCode VARCHAR(20) NOT NULL PRIMARY KEY, Family VARCHAR(60) NOT NULL, Zone VARCHAR(20) NOT NULL, Deposit DECIMAL(18,2) NOT NULL
     )`,
  );
  if (remove) {
    console.log(`Removing DEMO reference data from ${describeTarget()}`);
    await removeDemo(connection);
  } else {
    console.log(`Filling DEMO reference data in ${describeTarget()} (derived from the supplied files; not real reference data)`);
    await seedEquityDealers(connection);
    await seedEquityWarehouse(connection);
    await seedEquityBranches(connection);
    await seedPrices(connection);
    await seedUnderlyingPrices(connection);
    await seedMargin(connection);
    await seedPeak(connection);
    await seedLedger(connection);
    await seedNames(connection);
    await seedClientInfo(connection);
  }
} finally {
  await connection.end();
}
