// Runs Proc_mwplban_rpt and compares it, cell by cell, with the expected
// output supplied by the business (final_Output.xlsx).
//
//   npm run db:verify
//   npm run db:verify -- --expected D:\path\final_Output.xlsx
import { resolve } from 'node:path';
import ExcelJS from 'exceljs';
import mysql from 'mysql2/promise';
import { dbConfig, describeTarget } from './config.mjs';

const args = process.argv.slice(2);
const expectedIndex = args.indexOf('--expected');
const expectedPath = resolve(expectedIndex >= 0 ? args[expectedIndex + 1] : 'final_Output.xlsx');

/** Treats NULL and '' alike and compares numbers numerically ("6000.0000" = 6000). */
function normalise(value) {
  if (value === null || value === undefined || value === '') return '';
  const text = String(value).trim();
  const number = Number(text);
  return text !== '' && Number.isFinite(number) ? String(number) : text;
}

const workbook = new ExcelJS.Workbook();
await workbook.xlsx.readFile(expectedPath);
const sheet = workbook.worksheets[0];
const header = sheet.getRow(1).values.slice(1).map(String);
const expected = [];
for (let r = 2; r <= sheet.rowCount; r += 1) {
  const cells = sheet.getRow(r).values;
  if (cells.length === 0) continue;
  expected.push(Object.fromEntries(header.map((column, i) => [column, cells[i + 1] ?? null])));
}

const connection = await mysql.createConnection(dbConfig);
let actual;
let fields;
try {
  const [resultSets, resultFields] = await connection.query('CALL Proc_mwplban_rpt(?)', ['']);
  actual = resultSets[0];
  fields = resultFields[0].map((field) => field.name);
} finally {
  await connection.end();
}

console.log(`Procedure on ${describeTarget()} returned ${actual.length} rows; expected file has ${expected.length}.`);

const problems = [];
if (fields.join('|') !== header.join('|')) {
  problems.push(`Column list differs.\n    expected: ${header.join(', ')}\n    actual:   ${fields.join(', ')}`);
}

const keyOf = (row) => `${normalise(row.DealerID)} | ${normalise(row.SymbolSeries)}`;
const actualByKey = new Map(actual.map((row) => [keyOf(row), row]));
for (const want of expected) {
  const got = actualByKey.get(keyOf(want));
  if (!got) {
    problems.push(`Missing row: ${keyOf(want)}`);
    continue;
  }
  actualByKey.delete(keyOf(want));
  for (const column of header) {
    if (normalise(want[column]) !== normalise(got[column])) {
      problems.push(`${keyOf(want)} → ${column}: expected ${JSON.stringify(want[column])}, got ${JSON.stringify(got[column])}`);
    }
  }
}
for (const key of actualByKey.keys()) problems.push(`Unexpected extra row: ${key}`);

if (problems.length === 0) {
  console.log(`MATCH: all ${expected.length} rows × ${header.length} columns are identical.`);
} else {
  console.log(`MISMATCH (${problems.length}):`);
  for (const problem of problems) console.log(`  - ${problem}`);
  process.exitCode = 1;
}
