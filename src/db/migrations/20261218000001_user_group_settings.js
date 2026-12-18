'use strict';
// Full VICIdial user group settings (vicidial_user_groups), shift weekdays,
// and campaign transfer presets (vicidial_xfer_presets).

const USER_GROUP_COLUMNS = [
  ['forced_timeclock_login', 15, 'N'], // N | Y | ADMIN_EXEMPT
  ['shift_enforcement', 15, 'OFF'], // OFF | START | ALL | ADMIN_EXEMPT
  ['group_shifts', 1000, ''],
  ['agent_status_viewable_groups', 1000, '---ALL---'],
  ['agent_status_view_time', 1, 'N'],
  ['agent_call_log_view', 1, 'N'],
  ['agent_xfer_consultative', 1, 'Y'],
  ['agent_xfer_dial_override', 1, 'Y'],
  ['agent_xfer_vm_transfer', 1, 'Y'],
  ['agent_xfer_blind_transfer', 1, 'Y'],
  ['agent_xfer_dial_with_customer', 1, 'Y'],
  ['agent_xfer_park_customer_dial', 1, 'Y'],
  ['agent_xfer_park_3way', 1, 'Y'],
  ['agent_fullscreen', 1, 'N'],
  ['agent_allowed_chat_groups', 1000, '---ALL---'],
  ['allowed_reports', 2000, 'ALL REPORTS'],
  ['admin_viewable_groups', 1000, '---ALL---'],
  ['admin_viewable_call_times', 1000, '---ALL---'],
  ['admin_ip_list', 30, '---DISABLED---'],
  ['agent_ip_list', 30, '---DISABLED---'],
  ['api_ip_list', 30, '---DISABLED---'],
  ['webphone_url_override', 255, ''],
  ['webphone_dialpad_override', 15, 'DISABLED'], // DISABLED | Y | N | TOGGLE | TOGGLE_OFF
  ['webphone_auto_answer_override', 15, 'DISABLED'] // DISABLED | Y | N
];

exports.up = async function (knex) {
  await knex.schema.alterTable('user_groups', t => {
    for (const [name, len, def] of USER_GROUP_COLUMNS) t.string(name, len).notNullable().defaultTo(def);
  });
  // carry the old yes/no timeclock flag over
  await knex('user_groups').where('force_timeclock', 'Y').update({ forced_timeclock_login: 'Y' });

  await knex.schema.alterTable('shifts', t => {
    t.string('weekdays', 7).notNullable().defaultTo('0123456'); // 0 = Sunday
  });

  await knex.schema.alterTable('campaign_presets', t => {
    t.string('campaign_id', 20).notNullable().defaultTo('---ALL---');
    t.string('preset_number', 50).notNullable().defaultTo('');
    t.string('preset_dtmf', 50).notNullable().defaultTo('');
    t.string('preset_hide_number', 1).notNullable().defaultTo('N');
  });

  await knex.schema.alterTable('campaigns', t => {
    t.string('am_message_exten', 100).notNullable().defaultTo('vm-goodbye'); // sound played by "leave voicemail"
  });

  await knex.schema.alterTable('live_agents', t => {
    t.string('xfer_call_id', 64).notNullable().defaultTo(''); // third-party leg of a 3-way / consult
    t.string('xfer_number', 30).notNullable().defaultTo('');
    t.string('xfer_state', 15).notNullable().defaultTo(''); // DIALING | UP | PARKED (customer parked)
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('live_agents', t => { t.dropColumn('xfer_call_id'); t.dropColumn('xfer_number'); t.dropColumn('xfer_state'); });
  await knex.schema.alterTable('campaigns', t => { t.dropColumn('am_message_exten'); });
  await knex.schema.alterTable('campaign_presets', t => { t.dropColumn('campaign_id'); t.dropColumn('preset_number'); t.dropColumn('preset_dtmf'); t.dropColumn('preset_hide_number'); });
  await knex.schema.alterTable('shifts', t => { t.dropColumn('weekdays'); });
  await knex.schema.alterTable('user_groups', t => { for (const [name] of USER_GROUP_COLUMNS) t.dropColumn(name); });
};

exports.USER_GROUP_COLUMNS = USER_GROUP_COLUMNS;
