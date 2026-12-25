// Hawkeye API. One endpoint per report; each returns everything the screen
// needs in a single response. The browser does all grouping and calculation.
//
//   npm run api
import express from 'express';
import mysql from 'mysql2/promise';
import { dbConfig, describeTarget } from '../db/config.mjs';

const port = Number(process.env.API_PORT ?? 4000);

const pool = mysql.createPool({
  ...dbConfig,
  connectionLimit: 5,
  decimalNumbers: true, // DECIMAL columns arrive as JSON numbers, not strings
  dateStrings: true, // dates stay as stored ("2026-12-29 00:00:00"), no timezone shift
});

const app = express();

app.get('/api/health', async (_request, response) => {
  try {
    await pool.query('SELECT 1');
    response.json({ status: 'ok', database: dbConfig.database });
  } catch (error) {
    console.error('[health]', error.message);
    response.status(503).json({ status: 'error', message: 'Database is not reachable.' });
  }
});

/**
 * MWPL ban screen — every base position and trade record behind the report,
 * from Proc_mwplban_detail, as one flat array.
 * Query: ?loginId=  (optional, passed through to the procedure)
 */
app.get('/api/mwpl-ban-report', async (request, response) => {
  const loginId = String(request.query.loginId ?? '').slice(0, 10);
  try {
    const [resultSets] = await pool.query('CALL Proc_mwplban_detail(?)', [loginId]);
    const [basePositions, trades] = resultSets;
    const records = [...basePositions, ...trades];
    response.json({
      generatedAt: new Date().toISOString(),
      recordCount: records.length,
      basePositionCount: basePositions.length,
      tradeCount: trades.length,
      records,
    });
  } catch (error) {
    // Details stay in the server log; the client gets a plain message.
    console.error('[mwpl-ban-report]', error.message);
    response.status(500).json({ message: 'The MWPL ban report could not be loaded from the database.' });
  }
});

/** The finished report exactly as Proc_mwplban_rpt (the original procedure) produces it. */
app.get('/api/mwpl-ban-report/original', async (request, response) => {
  const loginId = String(request.query.loginId ?? '').slice(0, 10);
  try {
    const [resultSets] = await pool.query('CALL Proc_mwplban_rpt(?)', [loginId]);
    response.json({ generatedAt: new Date().toISOString(), rowCount: resultSets[0].length, rows: resultSets[0] });
  } catch (error) {
    console.error('[mwpl-ban-report/original]', error.message);
    response.status(500).json({ message: 'The original MWPL ban report could not be loaded.' });
  }
});

/**
 * The other four Hawkeye reports. Each endpoint calls one stored procedure and
 * returns its lines as they are; the browser does the roll-ups, sorting,
 * filtering and totals.
 */
const REPORTS = {
  'main-report': { call: 'CALL Proc_MainReport(?)', takesLogin: true, needs: ['prices', 'margin', 'peak', 'ledger'] },
  'position-report': { call: 'CALL PROC_positionreport(?)', takesLogin: true, needs: ['prices', 'underlyingPrices'] },
  'scenario-report': { call: 'CALL PROC_scenarioreport(?)', takesLogin: true, needs: ['prices', 'margin'] },
  'delta-position': { call: 'CALL Proc_deltaposition(?)', takesLogin: true, needs: [] },
  'underlying-report': { call: 'CALL PROC_Underlyingreport()', takesLogin: false, needs: ['prices', 'underlyingPrices', 'delta', 'margin'] },
};

/**
 * Plain-language notes about reference data that is missing, so a screen full
 * of zeros is never mistaken for a real result.
 */
const DEMO_LABELS = {
  prices: 'last traded prices',
  underlyingPrices: 'underlying prices',
  margin: 'margin',
  peak: 'peak margin',
  ledger: 'ledger',
  names: 'client names',
  equityDealers: 'dealer id of equity trades',
  equityWarehouse: 'warehouse code of equity trades',
  equityBranches: 'branch of equity clients',
  clientInfo: 'family, zone and deposit',
};

/** Items "npm run db:demo" filled. Empty when the table is absent (older database) or only real data is loaded. */
async function demoItems() {
  try {
    const [rows] = await pool.query('SELECT Item FROM DemoData');
    return new Set(rows.map((row) => row.Item));
  } catch {
    return new Set();
  }
}

async function dataNotes(needs) {
  const [[counts]] = await pool.query(
    `SELECT (SELECT COUNT(*) FROM ScripMaster WHERE LastRate IS NOT NULL AND LastRate <> 0) AS prices,
            (SELECT COUNT(*) FROM ScripMaster WHERE FutRate IS NOT NULL AND FutRate <> 0)   AS underlyingPrices,
            (SELECT COUNT(*) FROM SpanExposureMgnDW)     AS margin,
            (SELECT COUNT(*) FROM SpanExposureMgnDWPeak) AS peak,
            (SELECT COUNT(*) FROM LedgerBalances)        AS ledger,
            (SELECT COUNT(*) FROM Contract_Delta)        AS delta`,
  );
  const messages = {
    prices: 'ScripMaster has no last traded prices, so MTM figures are computed with a price of 0.',
    underlyingPrices: 'ScripMaster has no underlying prices (FutRate), so spot and delta-value columns are 0.',
    margin: 'SpanExposureMgnDW is empty, so margin columns are 0 or blank.',
    peak: 'SpanExposureMgnDWPeak is empty, so peak margin is 0.',
    ledger: 'LedgerBalances is empty, so ledger is 0.',
    delta: 'Contract_Delta is empty, so delta is blank.',
  };
  const notes = needs.filter((key) => Number(counts[key]) === 0).map((key) => messages[key]);
  // Say so when a figure on this screen rests on demo values (npm run db:demo).
  const demo = await demoItems();
  const used = [...needs, 'names', 'equityDealers', 'equityWarehouse', 'equityBranches', 'clientInfo'].filter((key) => demo.has(key));
  if (used.length > 0) {
    notes.unshift(`DEMO reference data is in use for: ${used.map((key) => DEMO_LABELS[key] ?? key).join(', ')}. Figures that depend on it are not real.`);
  }
  return notes;
}

for (const [name, report] of Object.entries(REPORTS)) {
  app.get(`/api/${name}`, async (request, response) => {
    const loginId = String(request.query.loginId ?? '').slice(0, 10);
    try {
      const [[resultSets], notes] = await Promise.all([
        pool.query(report.call, report.takesLogin ? [loginId] : []),
        dataNotes(report.needs),
      ]);
      const rows = resultSets[0];
      response.json({ generatedAt: new Date().toISOString(), rowCount: rows.length, notes, rows });
    } catch (error) {
      console.error(`[${name}]`, error.message);
      response.status(500).json({ message: 'The report could not be loaded from the database.' });
    }
  });
}

app.listen(port, () => {
  console.log(`Hawkeye API listening on http://localhost:${port} (database ${describeTarget()})`);
});
