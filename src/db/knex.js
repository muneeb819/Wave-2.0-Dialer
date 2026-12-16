'use strict';
const path = require('node:path');
const fs = require('node:fs');
const knexLib = require('knex');

// Build a Knex instance for MySQL/MariaDB (VICIdial's native database),
// Microsoft SQL Server, or SQLite (tests / single-box trials).
function createKnex(dbConfig) {
  const c = dbConfig;
  let options;
  if (c.client === 'mysql') {
    options = {
      client: 'mysql2',
      connection: {
        host: c.host, port: c.port || 3306, user: c.user, password: c.password, database: c.database,
        timezone: 'Z', dateStrings: false, supportBigNumbers: true, bigNumberStrings: false, charset: 'utf8mb4',
        ssl: c.ssl ? { rejectUnauthorized: true } : undefined
      },
      pool: { min: 0, max: c.poolMax }
    };
  } else if (c.client === 'mssql') {
    options = {
      client: 'mssql',
      connection: {
        server: c.host, port: c.port || 1433, user: c.user, password: c.password, database: c.database,
        options: { encrypt: true, trustServerCertificate: Boolean(c.trustServerCert), useUTC: true }
      },
      pool: { min: 0, max: c.poolMax }
    };
  } else {
    const file = c.filename === ':memory:' ? ':memory:' : path.resolve(c.filename);
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    options = {
      client: 'better-sqlite3',
      connection: { filename: file },
      useNullAsDefault: true,
      pool: {
        min: 1, max: 1,
        afterCreate(conn, done) { conn.pragma('journal_mode = WAL'); conn.pragma('foreign_keys = ON'); conn.pragma('busy_timeout = 5000'); done(); }
      }
    };
  }
  options.migrations = { directory: path.join(__dirname, 'migrations'), tableName: 'wave_migrations' };
  const knex = knexLib(options);
  knex.dialect = c.client;
  return knex;
}

module.exports = { createKnex };
