// Loads the supplied Excel exports into MySQL.
//
//   npm run db:load                       load ./data/*.xlsx into empty tables
//   npm run db:load -- --replace          empty the tables first, then load
//   npm run db:load -- --with-standins    also fill ScripMaster / BANScrips with
//                                         DEVELOPMENT stand-ins (see below)
//   npm run db:load -- --dir D:\exports   read the files from another folder
//
// A table that already has rows is left alone unless --replace is given.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ExcelJS from 'exceljs';
import mysql from 'mysql2/promise';
import { dbConfig, describeTarget } from './config.mjs';

const args = process.argv.slice(2);
const replace = args.includes('--replace');
const withStandins = args.includes('--with-standins');
const dirIndex = args.indexOf('--dir');
const dataDir = resolve(dirIndex >= 0 ? args[dirIndex + 1] : 'data');

const BATCH_SIZE = 2000;

// Columns that hold codes, not quantities. Excel stores '90372' as a number;
// they must go in as text so they compare with 'M001' and with each other.
const CODE_COLUMNS = new Set([
  'ClientCode', 'TMCode', 'DealerID', 'TerminalID', 'NNFCode', 'WareHouseCode', 'BranchId',
  'OrderNo', 'TradeNo', 'OrdTrdNo', 'SessionID',
  'CLEARING_MBR_CODE', 'TRADING_MBR_CODE', 'CLIENT_CODE',
]);

const FILES = [
  { file: 'MWPLBASEPOS02.xlsx', table: 'MWPLBASEPOS02' },
  { file: 'clientpositiondaily.xlsx', table: 'ClientPositionDaily' },
  { file: 'clientpositiondaily_pledge.xlsx', table: 'clientpositiondaily_pledge' },
  { file: 'SpanOptions.xlsx', table: 'SpanOptions' },
];

const pad = (value, length = 2) => String(value).padStart(length, '0');

/** Excel dates arrive as UTC instants that represent the sheet's wall-clock time. */
function formatDate(date) {
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}.${pad(date.getUTCMilliseconds(), 3)}`
  );
}

function plainValue(cell) {
  if (cell === null || cell === undefined) return null;
  if (cell instanceof Date) return cell;
  if (typeof cell === 'object') {
    if ('result' in cell) return plainValue(cell.result);
    if ('richText' in cell) return cell.richText.map((part) => part.text).join('');
    if ('text' in cell) return cell.text;
    return null;
  }
  return cell;
}

function convert(column, cell) {
  const value = plainValue(cell);
  if (value === null) return null;
  if (value instanceof Date) return formatDate(value);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    // The exports spell SQL NULL as the text "NULL".
    return trimmed === '' || trimmed.toUpperCase() === 'NULL' ? null : trimmed;
  }
  if (typeof value === 'number' && CODE_COLUMNS.has(column)) {
    // Avoid exponent notation for long order / session numbers.
    return Number.isInteger(value) ? BigInt(value).toString() : String(value);
  }
  return value;
}

async function loadFile(connection, { file, table }) {
  const path = join(dataDir, file);
  if (!existsSync(path)) {
    console.log(`  ${table}: skipped, ${file} not found in ${dataDir}`);
    return;
  }
  const [[{ existing }]] = await connection.query(`SELECT COUNT(*) AS existing FROM \`${table}\``);
  if (existing > 0 && !replace) {
    console.log(`  ${table}: skipped, already has ${existing} rows (use --replace to reload)`);
    return;
  }
  if (existing > 0) await connection.query(`TRUNCATE TABLE \`${table}\``);

  // Read whole (not streamed): the streaming reader does not resolve shared
  // strings or date formats reliably. The largest export (~155k rows) fits in memory.
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(path);
  const worksheet = workbook.worksheets[0];

  let columns = null;
  let insertSql = '';
  let batch = [];
  let total = 0;

  const flush = async () => {
    if (batch.length === 0) return;
    await connection.query(insertSql, [batch]);
    total += batch.length;
    batch = [];
  };

  for (let rowNumber = 1; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const cells = worksheet.getRow(rowNumber).values; // 1-based
    if (!columns) {
      columns = cells.slice(1).map((header) => String(plainValue(header)).trim());
      insertSql = `INSERT INTO \`${table}\` (${columns.map((c) => `\`${c}\``).join(', ')}) VALUES ?`;
      continue;
    }
    if (cells.length === 0) continue; // blank row
    batch.push(columns.map((column, index) => convert(column, cells[index + 1])));
    if (batch.length >= BATCH_SIZE) await flush();
  }
  await flush();
  console.log(`  ${table}: ${total} rows loaded from ${file}`);
}

/**
 * DEVELOPMENT STAND-INS — not real reference data.
 *
 * No export was supplied for ScripMaster or BANScrips, and the report returns
 * nothing without them. These rows are derived from the files that were
 * supplied, purely so the pipeline can run end to end:
 *   BANScrips   = every symbol present in MWPLBASEPOS02, TYPE 'X'
 *   ScripMaster = every derivative token seen in the position tables,
 *                 ExchType 'D', with no price (LastRate NULL), plus the
 *                 cash-segment tokens of the equity trades (ExchType 'C')
 *   Contract_Delta = SPAN delta per option token, 1 per future token
 * Replace both with the real tables before relying on the output.
 */
async function loadStandins(connection) {
  const [[{ bans }]] = await connection.query('SELECT COUNT(*) AS bans FROM BANScrips');
  if (bans === 0) {
    const [result] = await connection.query(
      "INSERT INTO BANScrips (ScripName, `Type`) SELECT DISTINCT SYMBOL, 'X' FROM MWPLBASEPOS02 WHERE SYMBOL IS NOT NULL",
    );
    console.log(`  BANScrips: ${result.affectedRows} STAND-IN rows (symbols found in MWPLBASEPOS02)`);
  } else {
    console.log(`  BANScrips: left as is (${bans} rows)`);
  }

  const [[{ scrips }]] = await connection.query('SELECT COUNT(*) AS scrips FROM ScripMaster');
  if (scrips === 0) {
    const [result] = await connection.query(
      `INSERT INTO ScripMaster (ScripCode, \`Name\`, ExchType, Exch, Series, LastRate)
       SELECT token, MIN(symbol), 'D', 'N', '', NULL
       FROM (
         SELECT xToken AS token, ScripCodeNse AS symbol FROM ClientPositionDaily WHERE AZCat = 'F' AND xToken IS NOT NULL
         UNION ALL
         SELECT xToken, ScripCodeNse FROM clientpositiondaily_pledge WHERE AZCat = 'F' AND xToken IS NOT NULL
         UNION ALL
         SELECT xtoken, SYMBOL FROM MWPLBASEPOS02 WHERE xtoken IS NOT NULL
       ) AS tokens
       GROUP BY token`,
    );
    console.log(`  ScripMaster: ${result.affectedRows} STAND-IN rows (derivative tokens, no prices)`);
  } else {
    console.log(`  ScripMaster: left as is (${scrips} rows)`);
  }

  // Cash-segment scrips, so equity trades appear in the position report.
  // A token already present is skipped: the reports join on the token alone,
  // so a second row for it would double every quantity.
  const [equity] = await connection.query(
    `INSERT INTO ScripMaster (ScripCode, \`Name\`, ExchType, Exch, Series, LastRate)
     SELECT C.xToken, MIN(C.ScripCodeNse), 'C', MIN(CASE WHEN C.\`Type\` = 'TB' THEN 'B' ELSE 'N' END), MIN(IFNULL(C.Series, '')), NULL
     FROM ClientPositionDaily C
     WHERE C.\`Type\` IN ('TN', 'TB', 'DC') AND C.xToken IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM ScripMaster S WHERE S.ScripCode = C.xToken)
     GROUP BY C.xToken`,
  );
  console.log(`  ScripMaster: ${equity.affectedRows} STAND-IN cash-segment rows added (no prices)`);

  // The underlying of a stand-in row is the symbol it was built from.
  const [underlying] = await connection.query('UPDATE ScripMaster SET UnderLying = `Name` WHERE UnderLying IS NULL');
  console.log(`  ScripMaster.UnderLying: ${underlying.affectedRows} STAND-IN values (copied from Name)`);

  // Contract_Delta = the SPAN delta of each option, and 1 for each future.
  const [[{ deltas }]] = await connection.query('SELECT COUNT(*) AS deltas FROM Contract_Delta');
  if (deltas === 0) {
    const [options] = await connection.query(
      'INSERT INTO Contract_Delta (xToken, DeltaFactor) SELECT XTOKEN, MAX(Delta) FROM SpanOptions WHERE XTOKEN IS NOT NULL GROUP BY XTOKEN',
    );
    const [futures] = await connection.query(
      `INSERT INTO Contract_Delta (xToken, DeltaFactor)
       SELECT token, 1
       FROM (
         SELECT xToken AS token FROM ClientPositionDaily WHERE AZCat = 'F' AND IFNULL(Series, '') = '' AND xToken IS NOT NULL
         UNION
         SELECT xToken FROM clientpositiondaily_pledge WHERE AZCat = 'F' AND IFNULL(Series, '') = '' AND xToken IS NOT NULL
       ) AS futureTokens
       WHERE NOT EXISTS (SELECT 1 FROM Contract_Delta D WHERE D.xToken = futureTokens.token)`,
    );
    console.log(`  Contract_Delta: ${options.affectedRows + futures.affectedRows} STAND-IN rows (SPAN delta for options, 1 for futures)`);
  } else {
    console.log(`  Contract_Delta: left as is (${deltas} rows)`);
  }
}

console.log(`Loading ${dataDir} into ${describeTarget()}`);
const connection = await mysql.createConnection(dbConfig);
try {
  for (const entry of FILES) await loadFile(connection, entry);
  if (withStandins) await loadStandins(connection);
  console.log('Done.');
} finally {
  await connection.end();
}
