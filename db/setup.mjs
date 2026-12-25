// Creates the database, the tables and the stored procedures.
// Safe to re-run: tables use CREATE IF NOT EXISTS, procedures are dropped and recreated.
//
//   npm run db:setup
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { dbConfig, describeTarget } from './config.mjs';

const here = dirname(fileURLToPath(import.meta.url));

/** Splits a .sql file into statements, honouring `DELIMITER xx` lines like the mysql client does. */
export function splitStatements(sql) {
  const statements = [];
  let delimiter = ';';
  let buffer = '';
  for (const line of sql.split(/\r?\n/)) {
    const directive = /^\s*DELIMITER\s+(\S+)\s*$/i.exec(line);
    if (directive) {
      delimiter = directive[1];
      continue;
    }
    buffer += `${line}\n`;
    const trimmed = buffer.trimEnd();
    if (trimmed.endsWith(delimiter)) {
      const statement = trimmed.slice(0, -delimiter.length).trim();
      // Skip chunks that hold only comments.
      if (statement.replace(/^\s*--.*$/gm, '').trim() !== '') statements.push(statement);
      buffer = '';
    }
  }
  return statements;
}

async function runFile(connection, file) {
  const statements = splitStatements(await readFile(file, 'utf8'));
  for (const statement of statements) await connection.query(statement);
  return statements.length;
}

const { database, ...server } = dbConfig;
console.log(`Setting up ${describeTarget()}`);

const connection = await mysql.createConnection(server);
try {
  await connection.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
  await connection.query(`USE \`${database}\``);

  console.log(`  schema.sql: ${await runFile(connection, join(here, 'schema.sql'))} statements`);

  // Columns added after the first release. CREATE TABLE IF NOT EXISTS leaves an
  // existing table alone, so they are added here when missing.
  const addedColumns = [
    ['ScripMaster', 'FutRate', 'DECIMAL(20,4) NULL'], // price of the underlying
    ['ScripMaster', 'UnderLying', 'VARCHAR(50) NULL'],
  ];
  for (const [table, column, definition] of addedColumns) {
    const [[{ present }]] = await connection.query(
      'SELECT COUNT(*) AS present FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
      [database, table, column],
    );
    if (!present) {
      await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
      console.log(`  ${table}.${column}: added`);
    }
  }

  const procedureDir = join(here, 'procedures');
  for (const file of (await readdir(procedureDir)).filter((name) => name.endsWith('.sql')).sort()) {
    await runFile(connection, join(procedureDir, file));
    console.log(`  procedures/${file}: created`);
  }
  console.log('Done.');
} finally {
  await connection.end();
}
