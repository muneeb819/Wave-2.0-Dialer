'use strict';
// Idempotent baseline data, inserted only when missing. Mirrors the records a
// fresh VICIdial install ships with (system statuses, default lists, call times).

const SYSTEM_STATUSES = [
  // id, name, selectable, human_answered, sale, dnc, callback, completed
  ['NEW', 'New Lead', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['QUEUE', 'Lead To Be Called', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['INCALL', 'Lead Being Called', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['DROP', 'Agent Not Available', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['PDROP', 'Outbound Pre-Routing Drop', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['NODISP', 'Agent Left Without Disposition', 'N', 'Y', 'N', 'N', 'N', 'N'],
  ['NA', 'No Answer AutoDial', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['AA', 'Answering Machine Auto', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['A', 'Answering Machine', 'Y', 'N', 'N', 'N', 'N', 'N'],
  ['B', 'Busy', 'Y', 'N', 'N', 'N', 'N', 'N'],
  ['DC', 'Disconnected Number', 'Y', 'N', 'N', 'N', 'N', 'Y'],
  ['ERI', 'Agent Error', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['N', 'No Answer', 'Y', 'N', 'N', 'N', 'N', 'N'],
  ['NI', 'Not Interested', 'Y', 'Y', 'N', 'N', 'N', 'Y'],
  ['NP', 'No Pitch No Price', 'Y', 'Y', 'N', 'N', 'N', 'N'],
  ['SALE', 'Sale Made', 'Y', 'Y', 'Y', 'N', 'N', 'Y'],
  ['DNC', 'Do Not Call', 'Y', 'Y', 'N', 'Y', 'N', 'Y'],
  ['CALLBK', 'Call Back', 'Y', 'Y', 'N', 'N', 'Y', 'N'],
  ['CBHOLD', 'Call Back Hold', 'N', 'Y', 'N', 'N', 'N', 'N'],
  ['XFER', 'Call Transferred', 'Y', 'Y', 'N', 'N', 'N', 'N'],
  ['WN', 'Wrong Number', 'Y', 'Y', 'N', 'N', 'N', 'Y'],
  ['AFTHRS', 'Inbound After Hours', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['INBND', 'Inbound Call', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['ADC', 'Disconnected Number Auto', 'N', 'N', 'N', 'N', 'N', 'Y'],
  ['CONG', 'Carrier Congestion', 'N', 'N', 'N', 'N', 'N', 'N'],
  ['RA', 'Remote Agent Handled', 'N', 'Y', 'N', 'N', 'N', 'N'],
  ['IVRXIT', 'Abandoned In IVR', 'N', 'N', 'N', 'N', 'N', 'N']
];

async function ensureDefaults(knex, { serverId = 'wave1' } = {}) {
  const now = new Date();
  const insertMissing = async (table, pk, rows) => {
    for (const row of rows) {
      const exists = await knex(table).where(pk, row[pk]).first();
      if (!exists) await knex(table).insert(row);
    }
  };

  await insertMissing('statuses', 'id', SYSTEM_STATUSES.map(([id, name, selectable, human, sale, dnc, callback, completed]) =>
    ({ id, name, selectable, human_answered: human, sale, dnc, callback, completed, updated_at: now })));

  await insertMissing('call_times', 'id', [
    { id: '24HRS', name: '24 Hours', start: '00:00', end: '23:59', active: 'Y', updated_at: now },
    { id: '9am-9pm', name: '9am to 9pm', start: '09:00', end: '21:00', active: 'Y', updated_at: now },
    { id: '9am-5pm', name: '9am to 5pm', start: '09:00', end: '17:00', active: 'Y', updated_at: now }
  ]);

  await insertMissing('user_groups', 'id', [{ id: 'ADMIN', name: 'WAVE DIALER ADMINISTRATORS', allowed_campaigns: '---ALL---', updated_at: now }]);

  await insertMissing('lists', 'list_id', [
    { list_id: '998', list_name: 'Default Manual list', list_description: 'Default manual dial list', campaign_id: '', active: 'N', call_time_id: 'campaign', updated_at: now },
    { list_id: '999', list_name: 'Default inbound list', list_description: 'Default inbound list', campaign_id: '', active: 'N', call_time_id: 'campaign', updated_at: now }
  ]);

  await insertMissing('system_settings', 'id', [
    { id: 'company_name', name: 'Company Name', value: 'Wave Dialer', updated_at: now },
    { id: 'default_server', name: 'Default Server', value: serverId, updated_at: now },
    { id: 'admin_email', name: 'Administrator Email', value: '', updated_at: now },
    { id: 'default_local_gmt', name: 'Default Lead Time Zone (IANA)', value: process.env.DIALER_TIMEZONE || 'UTC', updated_at: now },
    { id: 'allow_manual_dial_dnc', name: 'Allow manual dial to DNC numbers (Y/N)', value: 'N', updated_at: now }
  ]);

  await insertMissing('pause_codes', 'id', [
    { id: 'BRK', name: 'Break', billable: 'N', campaign_id: '---ALL---', updated_at: now },
    { id: 'LUNCH', name: 'Lunch', billable: 'N', campaign_id: '---ALL---', updated_at: now },
    { id: 'TRAIN', name: 'Training', billable: 'Y', campaign_id: '---ALL---', updated_at: now }
  ]);

  await insertMissing('servers', 'id', [{ id: serverId, name: 'Dialer server ' + serverId, ip: '', active: 'Y', updated_at: now }]);
}

module.exports = { ensureDefaults, SYSTEM_STATUSES };
