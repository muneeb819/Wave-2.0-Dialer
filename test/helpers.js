'use strict';
const request = require('supertest');
const { createApp } = require('../src/app');
const { SimDriver } = require('../src/telephony/sim');
const { createKnex } = require('../src/db/knex');
const { hashPassword } = require('../src/auth/passwords');

const quiet = { info() {}, warn() {}, error() {}, log() {} };

function testConfig(overrides = {}) {
  const db = process.env.TEST_DB === 'mysql'
    ? { client: 'mysql', host: '127.0.0.1', user: 'wave', password: 'wavepass', database: 'wave_test', poolMax: 5 }
    : process.env.TEST_DB === 'mssql'
      ? { client: 'mssql', host: '127.0.0.1', user: 'sa', password: process.env.TEST_MSSQL_PASSWORD || 'Wave_Test_Pass123', database: 'wave_test', trustServerCert: true, poolMax: 5 }
      : { client: 'sqlite', filename: ':memory:', poolMax: 1 };
  return {
    env: 'test', port: 0, host: '127.0.0.1', publicOrigin: '', trustProxy: false, timezone: 'UTC',
    db,
    session: { ttlHours: 1, cookieName: 'wave_sid', secureCookie: false },
    auth: { maxFailedLogins: 3, lockMinutes: 5 },
    telephony: { driver: 'sim', serverId: 'wave1', recordingDir: '/tmp/wave-rec', recordingUrlBase: '', sim: { autoEvents: false }, ami: {} },
    dialer: { enabled: false, tickMs: 1000, hopperEverySec: 0, adaptEverySec: 0, staleCallSec: 180 },
    uploads: { maxLeadFileMb: 5 },
    ...overrides
  };
}

async function setup(overrides) {
  const config = testConfig(overrides);
  const knex = createKnex(config.db);
  if (config.db.client === 'mysql') {
    await knex.raw('SET FOREIGN_KEY_CHECKS=0');
    const tables = await knex.raw('SHOW TABLES');
    for (const row of tables[0]) await knex.schema.dropTableIfExists(Object.values(row)[0]);
  }
  if (config.db.client === 'mssql') {
    const fks = await knex.raw("SELECT name, OBJECT_NAME(parent_object_id) AS tbl FROM sys.foreign_keys");
    for (const fk of fks) await knex.raw(`ALTER TABLE [${fk.tbl}] DROP CONSTRAINT [${fk.name}]`);
    const tables = await knex.raw("SELECT name FROM sys.tables");
    for (const row of tables) await knex.schema.dropTableIfExists(row.name);
  }
  const driver = new SimDriver({ autoEvents: false }, quiet);
  const ctx = await createApp(config, { knex, driver, logger: quiet, timers: false });
  ctx.config = config;
  return ctx;
}

async function addUser(knex, user, level, { group = 'ADMIN', password = 'password123', phone = '' } = {}) {
  await knex('users').insert({ user, full_name: 'User ' + user, pass_hash: await hashPassword(password), user_level: level, user_group: group, active: 'Y', phone_login: phone, created_at: new Date() });
}

async function login(app, user, password = 'password123') {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').set('X-Wave-CSRF', '1').send({ username: user, password });
  if (res.status !== 200) throw new Error('login failed ' + res.status + ' ' + JSON.stringify(res.body));
  const wrap = method => (url) => agent[method](url).set('X-Wave-CSRF', '1');
  return { agent, get: wrap('get'), post: wrap('post'), put: wrap('put'), del: wrap('delete') };
}

const flush = () => new Promise(r => setImmediate(r));
async function settle(engine) {
  for (let i = 0; i < 5; i++) { await flush(); await Promise.all([...engine.locks.values()]); }
}

module.exports = { setup, addUser, login, settle, quiet, testConfig };
