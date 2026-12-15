'use strict';
// Core schema. Table and column names follow VICIdial concepts
// (vicidial_users, vicidial_campaigns, vicidial_list, vicidial_hopper,
// vicidial_auto_calls, vicidial_live_agents, vicidial_log, vicidial_agent_log ...)
// in a portable form that runs on MySQL/MariaDB, SQL Server and SQLite.

const YN = (t, name, def = 'Y') => t.string(name, 1).notNullable().defaultTo(def);

// Simple id/name inventories used by the Admin screens.
const SIMPLE = {
  call_times: t => { t.string('start', 5).defaultTo('09:00'); t.string('end', 5).defaultTo('21:00'); YN(t, 'active'); },
  shifts: t => { t.string('start', 5).defaultTo('09:00'); t.string('end', 5).defaultTo('17:00'); },
  templates: t => { t.string('type', 30).defaultTo('AGENT'); t.text('body'); },
  conferences: t => { t.string('server', 30).defaultTo(''); },
  screen_labels: t => { t.string('value', 255).defaultTo(''); },
  screen_colors: t => { t.string('value', 255).defaultTo(''); },
  status_groups: t => { t.string('statuses', 1000).defaultTo(''); },
  cid_groups: t => { t.string('numbers', 4000).defaultTo(''); },
  voicemail: t => { t.string('server', 30).defaultTo(''); YN(t, 'active'); t.string('email', 255).defaultTo(''); },
  audio_store: t => { t.string('date', 30).defaultTo(''); },
  music_on_hold: t => { YN(t, 'active'); },
  vm_message_groups: t => { t.integer('messages').defaultTo(0); },
  settings_containers: t => { t.integer('entries').defaultTo(0); t.text('content'); },
  ip_lists: t => { t.integer('entries').defaultTo(0); t.string('ips', 4000).defaultTo(''); },
  queue_groups: t => { YN(t, 'active'); t.string('ingroups', 1000).defaultTo(''); },
  extension_groups: t => { t.integer('extensions').defaultTo(0); },
  campaign_hotkeys: t => { t.string('status', 20).defaultTo(''); t.string('campaign_id', 20).defaultTo('---ALL---'); },
  pause_codes: t => { YN(t, 'billable', 'N'); t.string('campaign_id', 20).defaultTo('---ALL---'); },
  campaign_presets: t => { t.string('dial_method', 20).defaultTo('RATIO'); t.string('level', 10).defaultTo('1'); },
  auto_alt_dial: t => { t.string('status', 20).defaultTo('AUTO'); }
};

exports.up = async function up(knex) {


  for (const [name, extra] of Object.entries(SIMPLE)) {
    await knex.schema.createTable(name, t => {
      t.string('id', 50).primary();
      t.string('name', 255).notNullable().defaultTo('');
      extra(t);
      t.dateTime('updated_at').nullable();
    });
  }

  await knex.schema.createTable('user_groups', t => {
    t.string('id', 30).primary();
    t.string('name', 255).notNullable().defaultTo('');
    t.integer('second_dial').defaultTo(0);
    YN(t, 'force_timeclock', 'N');
    t.string('allowed_campaigns', 2000).defaultTo('---ALL---');
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('users', t => {
    t.string('user', 20).primary();
    t.string('full_name', 100).notNullable().defaultTo('');
    t.string('pass_hash', 200).notNullable().defaultTo('');
    t.integer('user_level').notNullable().defaultTo(1);
    t.string('user_group', 30).notNullable().defaultTo('');
    YN(t, 'active');
    t.string('phone_login', 20).defaultTo('');
    t.integer('failed_logins').defaultTo(0);
    t.dateTime('locked_until').nullable();
    t.dateTime('last_login').nullable();
    t.dateTime('created_at').nullable();
    t.dateTime('updated_at').nullable();
    t.index(['user_group']);
  });

  await knex.schema.createTable('sessions', t => {
    t.string('token_hash', 64).primary();
    t.string('user', 20).notNullable();
    t.dateTime('created_at').notNullable();
    t.dateTime('expires_at').notNullable();
    t.string('ip', 64).defaultTo('');
    t.string('user_agent', 255).defaultTo('');
    t.index(['user']);
  });

  await knex.schema.createTable('carriers', t => {
    t.string('id', 30).primary();
    t.string('name', 255).defaultTo('');
    t.string('protocol', 10).defaultTo('PJSIP');
    t.string('dial_string', 255).defaultTo(''); // e.g. PJSIP/{number}@wave_uk
    t.string('dial_prefix', 20).defaultTo('');
    YN(t, 'active');
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('servers', t => {
    t.string('id', 30).primary();
    t.string('name', 255).defaultTo('');
    t.string('ip', 64).defaultTo('');
    YN(t, 'active');
    t.string('load', 20).defaultTo('');
    t.integer('channels').defaultTo(0);
    t.integer('agents').defaultTo(0);
    t.string('cpu', 10).defaultTo('');
    t.string('disk', 10).defaultTo('');
    t.string('ami_state', 20).defaultTo('');
    t.dateTime('heartbeat_at').nullable();
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('phones', t => {
    t.string('id', 20).primary(); // extension
    t.string('name', 255).defaultTo('');
    t.string('server', 30).defaultTo('');
    t.string('status', 20).defaultTo('ACTIVE');
    t.string('protocol', 10).defaultTo('PJSIP');
    t.string('dial_string', 255).defaultTo(''); // default <protocol>/<id>
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('system_settings', t => {
    t.string('id', 60).primary();
    t.string('name', 255).defaultTo('');
    t.string('value', 2000).defaultTo('');
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('statuses', t => { // system statuses
    t.string('id', 10).primary();
    t.string('name', 100).defaultTo('');
    YN(t, 'selectable');
    YN(t, 'human_answered', 'N');
    YN(t, 'sale', 'N');
    YN(t, 'dnc', 'N');
    YN(t, 'callback', 'N');
    YN(t, 'completed', 'N');
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('campaign_statuses', t => {
    t.string('id', 10).notNullable();
    t.string('campaign_id', 20).notNullable().defaultTo('---ALL---');
    t.string('name', 100).defaultTo('');
    YN(t, 'selectable');
    t.string('hotkey', 1).defaultTo('N');
    YN(t, 'human_answered', 'N');
    YN(t, 'callback', 'N');
    YN(t, 'sale', 'N');
    YN(t, 'dnc', 'N');
    t.dateTime('updated_at').nullable();
    t.primary(['id', 'campaign_id']);
  });

  await knex.schema.createTable('scripts', t => {
    t.string('id', 20).primary();
    t.string('name', 255).defaultTo('');
    YN(t, 'active');
    t.string('user_group', 30).defaultTo('---ALL---');
    t.string('color', 20).defaultTo('#ffffff');
    t.text('text');
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('lead_filters', t => {
    t.string('id', 20).primary();
    t.string('name', 255).defaultTo('');
    t.string('user_group', 30).defaultTo('---ALL---');
    t.text('rule'); // safe mini-language, see src/dialer/filters.js
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('campaigns', t => {
    t.string('campaign_id', 20).primary();
    t.string('campaign_name', 255).defaultTo('');
    YN(t, 'active');
    t.string('user_group', 30).defaultTo('---ALL---');
    t.string('dial_method', 20).defaultTo('RATIO');
    t.decimal('auto_dial_level', 6, 2).defaultTo(1);
    t.decimal('adaptive_max_level', 6, 2).defaultTo(3);
    t.decimal('adaptive_dropped_pct', 5, 2).defaultTo(3);
    t.decimal('current_dial_level', 6, 2).nullable();
    t.string('lead_order', 20).defaultTo('DOWN');
    t.string('dial_statuses', 500).defaultTo(' NEW -');
    t.string('dial_prefix', 50).defaultTo('');
    t.string('carrier_id', 30).defaultTo('');
    t.string('campaign_cid', 20).defaultTo('');
    t.string('cid_group_id', 50).defaultTo('');
    t.string('call_time_id', 50).defaultTo('24HRS');
    t.string('script_id', 20).defaultTo('');
    t.string('lead_filter_id', 20).defaultTo('');
    t.integer('dial_timeout').defaultTo(26);
    t.integer('drop_call_seconds').defaultTo(5);
    t.integer('hopper_level').defaultTo(50);
    t.integer('wrapup_seconds').defaultTo(0);
    t.string('next_agent_call', 30).defaultTo('longest_wait_time');
    t.string('recording', 10).defaultTo('NEVER'); // NEVER | ONDEMAND | ALLCALLS
    YN(t, 'amd', 'N');
    YN(t, 'use_internal_dnc');
    YN(t, 'available_only_tally', 'N');
    YN(t, 'pause_after_dispo', 'N');
    t.string('manual_dial_list_id', 20).defaultTo('998');
    t.string('closer_campaigns', 2000).defaultTo(''); // in-groups agents can take
    t.string('xfer_groups', 2000).defaultTo('');
    t.integer('max_attempts').defaultTo(0); // 0 = unlimited
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('lead_recycle', t => {
    t.string('id', 30).primary();
    t.string('name', 255).defaultTo('');
    t.string('campaign_id', 20).defaultTo('---ALL---');
    t.string('status', 10).defaultTo('NA');
    t.integer('attempt_delay').defaultTo(60); // minutes
    t.integer('attempt_maximum').defaultTo(3);
    YN(t, 'active');
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('list_mix', t => {
    t.string('id', 30).primary();
    t.string('campaign_id', 20).notNullable();
    t.string('list_id', 20).notNullable();
    t.integer('ratio').defaultTo(1);
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('campaign_cids', t => { // AC-CID
    t.string('id', 30).primary();
    t.string('campaign_id', 20).defaultTo('');
    t.string('name', 100).defaultTo('');
    t.string('areacode', 10).defaultTo('');
    t.string('outbound_cid', 20).defaultTo('');
    YN(t, 'active');
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('lists', t => {
    t.string('list_id', 20).primary();
    t.string('list_name', 255).defaultTo('');
    t.string('list_description', 255).defaultTo('');
    t.string('campaign_id', 20).defaultTo('');
    YN(t, 'active', 'N');
    t.string('reset_time', 100).defaultTo('');
    t.string('call_time_id', 50).defaultTo('campaign');
    t.dateTime('list_lastcalldate').nullable();
    t.dateTime('updated_at').nullable();
    t.index(['campaign_id']);
  });

  await knex.schema.createTable('leads', t => {
    t.bigIncrements('lead_id').primary();
    t.string('list_id', 20).notNullable();
    t.string('status', 10).notNullable().defaultTo('NEW');
    t.string('user', 20).defaultTo('');
    t.string('vendor_lead_code', 50).defaultTo('');
    t.string('source_id', 50).defaultTo('');
    t.string('phone_code', 10).defaultTo('');
    t.string('phone_number', 20).notNullable();
    t.string('title', 10).defaultTo('');
    t.string('first_name', 50).defaultTo('');
    t.string('last_name', 50).defaultTo('');
    t.string('address1', 100).defaultTo('');
    t.string('city', 50).defaultTo('');
    t.string('state', 10).defaultTo('');
    t.string('postal_code', 20).defaultTo('');
    t.string('country_code', 3).defaultTo('');
    t.string('alt_phone', 20).defaultTo('');
    t.string('email', 100).defaultTo('');
    t.string('comments', 1000).defaultTo('');
    t.decimal('gmt_offset', 4, 2).nullable();
    t.integer('called_count').notNullable().defaultTo(0);
    t.dateTime('last_local_call_time').nullable();
    t.string('campaign_id', 20).defaultTo('');
    t.dateTime('entry_date').nullable();
    t.dateTime('modify_date').nullable();
    t.index(['list_id', 'status']);
    t.index(['phone_number']);
  });

  await knex.schema.createTable('dnc', t => {
    t.increments('dnc_id').primary();
    t.string('phone_number', 20).notNullable();
    t.string('campaign_id', 20).defaultTo(''); // '' = system-wide
    t.string('list_id', 20).defaultTo('');
    t.string('reason', 50).defaultTo('');
    t.string('comments', 255).defaultTo('');
    t.string('added_by', 20).defaultTo('');
    t.dateTime('created_at').nullable();
    t.unique(['phone_number', 'campaign_id']);
  });

  await knex.schema.createTable('inbound_groups', t => {
    t.string('group_id', 30).primary();
    t.string('group_name', 255).defaultTo('');
    YN(t, 'active');
    t.string('group_color', 20).defaultTo('#2f80c1');
    t.string('next_agent_call', 30).defaultTo('longest_wait_time');
    t.integer('queue_priority').defaultTo(0);
    t.integer('drop_call_seconds').defaultTo(360);
    t.string('drop_action', 20).defaultTo('HANGUP'); // HANGUP | VOICEMAIL | IN_GROUP
    t.string('drop_target', 50).defaultTo('');
    t.string('call_time_id', 50).defaultTo('24HRS');
    t.string('after_hours_action', 20).defaultTo('HANGUP');
    t.string('after_hours_target', 50).defaultTo('');
    t.string('list_id', 20).defaultTo('999');
    t.string('campaign_id', 20).defaultTo('');
    t.string('script_id', 20).defaultTo('');
    t.string('moh', 50).defaultTo('default');
    t.string('recording', 10).defaultTo('NEVER');
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('dids', t => {
    t.string('did_pattern', 30).primary();
    t.string('description', 255).defaultTo('');
    YN(t, 'active');
    t.string('route', 20).defaultTo('GROUP'); // GROUP | AGENT | IVR | HANGUP
    t.string('group_id', 30).defaultTo('');
    t.string('user', 20).defaultTo('');
    t.string('menu_id', 30).defaultTo('');
    t.string('filter_phone_group_id', 30).defaultTo('');
    t.string('filter_action', 20).defaultTo('HANGUP');
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('call_menus', t => {
    t.string('menu_id', 30).primary();
    t.string('menu_name', 255).defaultTo('');
    YN(t, 'active');
    t.string('prompt', 255).defaultTo('');
    t.integer('timeout').defaultTo(10);
    t.text('options_json'); // [{digit:"1", route:"GROUP", target:"FE_IN"}]
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('filter_phone_groups', t => {
    t.string('id', 30).primary();
    t.string('name', 255).defaultTo('');
    t.dateTime('updated_at').nullable();
  });
  await knex.schema.createTable('filter_phone_numbers', t => {
    t.increments('id').primary();
    t.string('group_id', 30).notNullable();
    t.string('phone_number', 20).notNullable();
    t.string('description', 255).defaultTo('');
    t.unique(['group_id', 'phone_number']);
  });

  await knex.schema.createTable('remote_agents', t => {
    t.string('user', 20).primary();
    t.integer('lines').defaultTo(1);
    t.string('server', 30).defaultTo('');
    t.string('conf_exten', 20).defaultTo('');
    t.string('user_group', 30).defaultTo('---ALL---');
    t.string('status', 10).defaultTo('ACTIVE');
    t.string('campaign_id', 20).defaultTo('');
    t.string('dial_string', 255).defaultTo(''); // external number/trunk the dialer rings
    t.dateTime('updated_at').nullable();
  });

  await knex.schema.createTable('timeclock', t => {
    t.string('id', 40).primary();
    t.string('user', 20).notNullable();
    t.dateTime('punch_in').notNullable();
    t.dateTime('punch_out').nullable();
    t.string('ip', 64).defaultTo('');
    t.index(['user']);
  });

  // ---- live / operational tables -----------------------------------------
  await knex.schema.createTable('live_agents', t => {
    t.string('user', 20).primary();
    t.string('campaign_id', 20).notNullable();
    t.string('status', 10).notNullable().defaultTo('PAUSED'); // READY QUEUE INCALL PAUSED DISPO CLOSER
    t.string('pause_code', 10).defaultTo('');
    t.string('conf_exten', 20).defaultTo('');
    t.string('phone', 20).defaultTo('');
    t.string('phone_channel', 120).defaultTo('');
    t.string('phone_state', 20).defaultTo('IDLE'); // IDLE RINGING UP
    t.string('closer_campaigns', 2000).defaultTo('');
    t.string('call_id', 40).defaultTo('');
    t.string('log_id', 48).defaultTo('');
    t.bigInteger('lead_id').nullable();
    t.string('ingroup_id', 30).defaultTo('');
    t.string('last_result', 10).defaultTo('');
    t.integer('calls_today').defaultTo(0);
    t.bigInteger('agent_log_id').nullable();
    t.string('remote', 1).defaultTo('N');
    t.dateTime('login_time').notNullable();
    t.dateTime('last_state_change').notNullable();
    t.dateTime('last_call_time').nullable();
    t.dateTime('last_call_finish').nullable();
    t.dateTime('last_update').nullable();
  });

  await knex.schema.createTable('auto_calls', t => {
    t.string('call_id', 40).primary();
    t.string('direction', 3).notNullable(); // OUT | IN
    t.string('campaign_id', 20).defaultTo('');
    t.string('ingroup_id', 30).defaultTo('');
    t.bigInteger('lead_id').nullable();
    t.string('list_id', 20).defaultTo('');
    t.string('phone_number', 20).defaultTo('');
    t.string('did', 30).defaultTo('');
    t.string('status', 10).notNullable(); // SENT RINGING LIVE QUEUE INCALL IVR CLOSER
    t.string('user', 20).defaultTo('');
    t.string('channel', 120).defaultTo('');
    t.string('uniqueid', 40).defaultTo('');
    t.integer('queue_priority').defaultTo(0);
    t.string('manual', 1).defaultTo('N');
    t.string('log_id', 48).defaultTo('');
    t.string('recording', 1).defaultTo('N');
    t.dateTime('call_time').notNullable();
    t.dateTime('answer_time').nullable();
    t.dateTime('queue_time').nullable();
    t.dateTime('last_update').nullable();
    t.index(['campaign_id', 'status']);
  });

  await knex.schema.createTable('hopper', t => {
    t.bigIncrements('hopper_id').primary();
    t.bigInteger('lead_id').notNullable();
    t.string('campaign_id', 20).notNullable();
    t.string('list_id', 20).defaultTo('');
    t.string('status', 10).notNullable().defaultTo('READY'); // READY QUEUE
    t.integer('priority').defaultTo(0);
    t.string('source', 2).defaultTo('S'); // S standard, R recycle, C callback
    t.string('user', 20).defaultTo('');
    t.dateTime('created_at').notNullable();
    t.index(['campaign_id', 'status', 'priority']);
    t.unique(['lead_id']);
  });

  await knex.schema.createTable('call_log', t => { // vicidial_log + vicidial_closer_log
    t.string('call_id', 48).primary();
    t.string('channel_id', 40).defaultTo('');
    t.string('direction', 3).notNullable();
    t.bigInteger('lead_id').nullable();
    t.string('list_id', 20).defaultTo('');
    t.string('campaign_id', 20).defaultTo('');
    t.string('ingroup_id', 30).defaultTo('');
    t.string('did', 30).defaultTo('');
    t.string('phone_number', 20).defaultTo('');
    t.string('user', 20).defaultTo('');
    t.string('user_group', 30).defaultTo('');
    t.string('status', 10).defaultTo('');
    t.string('term_reason', 20).defaultTo('');
    t.string('manual', 1).defaultTo('N');
    t.dateTime('call_date').notNullable();
    t.dateTime('answer_time').nullable();
    t.dateTime('end_time').nullable();
    t.integer('queue_seconds').defaultTo(0);
    t.integer('length_in_sec').defaultTo(0);
    t.integer('talk_sec').defaultTo(0);
    t.string('comments', 255).defaultTo('');
    t.index(['call_date']);
    t.index(['campaign_id', 'call_date']);
    t.index(['user', 'call_date']);
    t.index(['lead_id']);
  });

  await knex.schema.createTable('agent_log', t => {
    t.bigIncrements('agent_log_id').primary();
    t.string('user', 20).notNullable();
    t.string('campaign_id', 20).defaultTo('');
    t.string('user_group', 30).defaultTo('');
    t.dateTime('event_time').notNullable();
    t.bigInteger('lead_id').nullable();
    t.string('call_id', 40).defaultTo('');
    t.integer('pause_sec').defaultTo(0);
    t.integer('wait_sec').defaultTo(0);
    t.integer('talk_sec').defaultTo(0);
    t.integer('dispo_sec').defaultTo(0);
    t.string('status', 10).defaultTo('');
    t.string('sub_status', 10).defaultTo(''); // pause code
    t.dateTime('pause_epoch').nullable();
    t.dateTime('wait_epoch').nullable();
    t.dateTime('talk_epoch').nullable();
    t.dateTime('dispo_epoch').nullable();
    t.index(['user', 'event_time']);
    t.index(['event_time']);
  });

  await knex.schema.createTable('user_log', t => {
    t.bigIncrements('id').primary();
    t.string('user', 20).notNullable();
    t.string('event', 20).notNullable(); // LOGIN LOGOUT ADMIN_LOGIN
    t.string('campaign_id', 20).defaultTo('');
    t.string('user_group', 30).defaultTo('');
    t.dateTime('event_time').notNullable();
    t.string('ip', 64).defaultTo('');
    t.index(['user', 'event_time']);
  });

  await knex.schema.createTable('callbacks', t => {
    t.bigIncrements('callback_id').primary();
    t.bigInteger('lead_id').notNullable();
    t.string('list_id', 20).defaultTo('');
    t.string('campaign_id', 20).defaultTo('');
    t.string('status', 10).notNullable().defaultTo('ACTIVE'); // ACTIVE LIVE INACTIVE
    t.string('lead_status', 10).defaultTo('CALLBK');
    t.string('user', 20).defaultTo('');
    t.string('recipient', 10).defaultTo('ANYONE'); // ANYONE | USERONLY
    t.dateTime('callback_time').notNullable();
    t.dateTime('entry_time').notNullable();
    t.string('comments', 255).defaultTo('');
    t.index(['status', 'callback_time']);
  });

  await knex.schema.createTable('recordings', t => {
    t.bigIncrements('recording_id').primary();
    t.string('call_id', 40).defaultTo('');
    t.bigInteger('lead_id').nullable();
    t.string('user', 20).defaultTo('');
    t.string('filename', 255).notNullable();
    t.string('location', 500).defaultTo('');
    t.dateTime('start_time').notNullable();
    t.dateTime('end_time').nullable();
    t.integer('length_in_sec').defaultTo(0);
    t.index(['lead_id']);
  });

  await knex.schema.createTable('admin_log', t => {
    t.bigIncrements('id').primary();
    t.dateTime('event_time').notNullable();
    t.string('user', 20).defaultTo('');
    t.string('ip', 64).defaultTo('');
    t.string('section', 40).defaultTo('');
    t.string('action', 20).defaultTo('');
    t.string('record_id', 100).defaultTo('');
    t.string('details', 2000).defaultTo('');
    t.index(['event_time']);
  });

  await knex.schema.createTable('chat_messages', t => {
    t.bigIncrements('id').primary();
    t.string('user', 20).notNullable();
    t.string('room', 30).defaultTo('admin');
    t.string('message', 1000).notNullable();
    t.dateTime('created_at').notNullable();
  });

  await knex.schema.createTable('dial_stats', t => { // per campaign daily counters (adaptive dialing)
    t.string('campaign_id', 20).notNullable();
    t.string('day', 10).notNullable();
    t.integer('calls').defaultTo(0);
    t.integer('answers').defaultTo(0);
    t.integer('drops').defaultTo(0);
    t.primary(['campaign_id', 'day']);
  });
};

exports.down = async function down(knex) {
  const tables = ['dial_stats', 'chat_messages', 'admin_log', 'recordings', 'callbacks', 'user_log', 'agent_log', 'call_log', 'hopper', 'auto_calls', 'live_agents',
    'timeclock', 'remote_agents', 'filter_phone_numbers', 'filter_phone_groups', 'call_menus', 'dids', 'inbound_groups', 'dnc', 'leads', 'lists',
    'campaign_cids', 'list_mix', 'lead_recycle', 'campaigns', 'lead_filters', 'scripts', 'campaign_statuses', 'statuses', 'system_settings', 'phones',
    'servers', 'carriers', 'sessions', 'users', 'user_groups', ...Object.keys(SIMPLE)];
  for (const t of tables) await knex.schema.dropTableIfExists(t);
};

exports.SIMPLE_TABLES = Object.keys(SIMPLE);
