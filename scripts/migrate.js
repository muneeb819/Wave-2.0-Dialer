'use strict';
// Create or upgrade the database schema and baseline records.
const { config, validate } = require('../src/config');
const { createKnex } = require('../src/db/knex');
const { ensureDefaults } = require('../src/db/defaults');

(async () => {
  validate();
  const knex = createKnex(config.db);
  try {
    const [batch, files] = await knex.migrate.latest();
    console.log(files.length ? `Applied batch ${batch}: ${files.join(', ')}` : 'Schema is up to date.');
    await ensureDefaults(knex, { serverId: config.telephony.serverId });
    console.log('Baseline records checked.');
  } finally {
    await knex.destroy();
  }
})().catch(err => { console.error('Migration failed:', err.message); process.exit(1); });
