'use strict';
// Create (or reset the password of) a level 9 administrator.
// Usage: npm run create-admin -- <username> "<Full Name>"
// The password is read from the WAVE_ADMIN_PASSWORD environment variable or
// typed at a hidden prompt, so it never lands in shell history.
const readline = require('node:readline');
const { config, validate } = require('../src/config');
const { createKnex } = require('../src/db/knex');
const { ensureDefaults } = require('../src/db/defaults');
const { hashPassword } = require('../src/auth/passwords');

function askHidden(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = s => { if (s.includes(question)) rl.output.write(s); };
    rl.question(question, answer => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  });
}

(async () => {
  validate();
  const [user, name = 'Administrator'] = process.argv.slice(2);
  if (!user || !/^[A-Za-z0-9_.-]{2,20}$/.test(user)) throw new Error('Usage: npm run create-admin -- <username> "<Full Name>"');
  const password = process.env.WAVE_ADMIN_PASSWORD || await askHidden('Password (min 8 chars): ');
  const knex = createKnex(config.db);
  try {
    await knex.migrate.latest();
    await ensureDefaults(knex, { serverId: config.telephony.serverId });
    const pass_hash = await hashPassword(password);
    const now = new Date();
    const existing = await knex('users').where('user', user).first();
    if (existing) {
      await knex('users').where('user', user).update({ pass_hash, user_level: 9, active: 'Y', failed_logins: 0, locked_until: null, updated_at: now });
      await knex('sessions').where('user', user).delete();
      console.log(`Updated administrator ${user}.`);
    } else {
      await knex('users').insert({ user, full_name: name, pass_hash, user_level: 9, user_group: 'ADMIN', active: 'Y', created_at: now, updated_at: now });
      console.log(`Created administrator ${user}.`);
    }
  } finally {
    await knex.destroy();
  }
})().catch(err => { console.error(err.message); process.exit(1); });
