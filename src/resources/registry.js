'use strict';
// Maps every collection the admin UI keeps in VI.data.state onto a database
// table. The UI shape (camelCase keys, string values, "Y"/"N" flags) is
// preserved so the existing screens work unchanged; the database keeps
// VICIdial-style column names.
//
// field: { ui, db, type: 'str'|'int'|'num'|'yn'|'date', max?, pattern?, values?, readOnly?, writeOnly? }

const ID = /^[A-Za-z0-9_.-]{1,50}$/;
const LIST = /^[A-Za-z0-9_. -]*$/; // space separated IDs, ---ALL--- etc.
const DIGITS = /^[0-9]{2,20}$/;
const HHMM = /^([01]?\d|2[0-3]):?[0-5]\d$/;

function f(ui, db, type = 'str', extra = {}) { return { ui, db: db || ui, type, ...extra }; }

const LEVEL_ADMIN = 8;
const LEVEL_SYSTEM = 9;

const resources = {
  users: {
    table: 'users', pk: 'user', uiKey: 'id', section: 'users',
    fields: [
      f('id', 'user', 'str', { pattern: /^[A-Za-z0-9_.-]{2,20}$/ }),
      f('name', 'full_name', 'str', { max: 100, required: true }),
      f('level', 'user_level', 'int', { min: 1, max: 9 }),
      f('group', 'user_group', 'str', { max: 30 }),
      f('active', 'active', 'yn'),
      f('phone', 'phone_login', 'str', { max: 20 })
    ],
    order: 'user'
  },
  groups: {
    table: 'user_groups', pk: 'id', uiKey: 'id', section: 'user_groups',
    fields: [
      f('id', 'id', 'str', { pattern: ID }), f('name', 'name', 'str', { max: 255, required: true }),
      f('second', 'second_dial', 'int', { min: 0 }),
      f('force', 'forced_timeclock_login', 'str', { values: ['N', 'Y', 'ADMIN_EXEMPT'] }),
      f('shiftEnforcement', 'shift_enforcement', 'str', { values: ['OFF', 'START', 'ALL', 'ADMIN_EXEMPT'] }),
      f('campaigns', 'allowed_campaigns', 'str', { max: 2000, pattern: LIST }),
      f('shifts', 'group_shifts', 'str', { max: 1000, pattern: LIST }),
      f('statusGroups', 'agent_status_viewable_groups', 'str', { max: 1000, pattern: LIST }),
      f('statusViewTime', 'agent_status_view_time', 'yn'),
      f('callLogView', 'agent_call_log_view', 'yn'),
      f('xferConsultative', 'agent_xfer_consultative', 'yn'),
      f('xferDialOverride', 'agent_xfer_dial_override', 'yn'),
      f('xferVoicemail', 'agent_xfer_vm_transfer', 'yn'),
      f('xferBlind', 'agent_xfer_blind_transfer', 'yn'),
      f('xferDialWithCustomer', 'agent_xfer_dial_with_customer', 'yn'),
      f('xferParkCustomerDial', 'agent_xfer_park_customer_dial', 'yn'),
      f('xferPark3way', 'agent_xfer_park_3way', 'yn'),
      f('fullscreen', 'agent_fullscreen', 'yn'),
      f('chatGroups', 'agent_allowed_chat_groups', 'str', { max: 1000, pattern: LIST }),
      f('reports', 'allowed_reports', 'str', { max: 2000, pattern: /^[A-Za-z0-9 _.:,()/&-]*$/ }),
      f('adminGroups', 'admin_viewable_groups', 'str', { max: 1000, pattern: LIST }),
      f('adminCallTimes', 'admin_viewable_call_times', 'str', { max: 1000, pattern: LIST }),
      f('adminIpList', 'admin_ip_list', 'str', { pattern: /^[A-Za-z0-9_.-]{1,30}$|^---DISABLED---$/ }),
      f('agentIpList', 'agent_ip_list', 'str', { pattern: /^[A-Za-z0-9_.-]{1,30}$|^---DISABLED---$/ }),
      f('apiIpList', 'api_ip_list', 'str', { pattern: /^[A-Za-z0-9_.-]{1,30}$|^---DISABLED---$/ }),
      f('webphoneUrl', 'webphone_url_override', 'str', { max: 255, pattern: /^$|^wss?:\/\/[A-Za-z0-9.:/_-]+$/ }),
      f('webphoneDialpad', 'webphone_dialpad_override', 'str', { values: ['DISABLED', 'Y', 'N', 'TOGGLE', 'TOGGLE_OFF'] }),
      f('webphoneAutoAnswer', 'webphone_auto_answer_override', 'str', { values: ['DISABLED', 'Y', 'N'] })
    ],
    computed: ['users', 'active'],
    order: 'id'
  },
  campaigns: {
    table: 'campaigns', pk: 'campaign_id', uiKey: 'id', section: 'campaigns',
    fields: [
      f('id', 'campaign_id', 'str', { pattern: /^[A-Za-z0-9_-]{1,20}$/ }),
      f('name', 'campaign_name', 'str', { max: 255, required: true }),
      f('active', 'active', 'yn'),
      f('group', 'user_group', 'str', { max: 30 }),
      f('dialMethod', 'dial_method', 'str', { values: ['RATIO', 'MANUAL', 'ADAPT_HARD_LIMIT', 'ADAPT_AVG', 'ADAPT_TAPERED', 'INBOUND_MAN'] }),
      f('level', 'auto_dial_level', 'num', { min: 0, max: 20 }),
      f('leadOrder', 'lead_order', 'str', { values: ['RANDOM', 'DOWN', 'UP', 'OLDEST', 'NEWEST', 'DOWN COUNT', 'UP COUNT'] }),
      f('dialStatus', 'dial_statuses', 'str', { max: 500 }),
      f('dp', 'dial_prefix', 'str', { pattern: /^[0-9*#+]{0,20}$/ }),
      f('carrier', 'carrier_id', 'str', { max: 30 }),
      f('callerId', 'campaign_cid', 'str', { max: 20 }),
      f('cidGroup', 'cid_group_id', 'str', { max: 50 }),
      f('callTime', 'call_time_id', 'str', { max: 50 }),
      f('script', 'script_id', 'str', { max: 20 }),
      f('filter', 'lead_filter_id', 'str', { max: 20 }),
      f('dialTimeout', 'dial_timeout', 'int', { min: 5, max: 120 }),
      f('dropSeconds', 'drop_call_seconds', 'int', { min: 0, max: 120 }),
      f('hopperLevel', 'hopper_level', 'int', { min: 1, max: 5000 }),
      f('wrapup', 'wrapup_seconds', 'int', { min: 0, max: 600 }),
      f('nextAgent', 'next_agent_call', 'str', { values: ['longest_wait_time', 'random', 'fewest_calls', 'oldest_call_finish', 'oldest_call_start'] }),
      f('recording', 'recording', 'str', { values: ['NEVER', 'ONDEMAND', 'ALLCALLS'] }),
      f('amd', 'amd', 'yn'),
      f('useDnc', 'use_internal_dnc', 'yn'),
      f('availableOnly', 'available_only_tally', 'yn'),
      f('pauseAfterDispo', 'pause_after_dispo', 'yn'),
      f('manualList', 'manual_dial_list_id', 'str', { max: 20 }),
      f('closers', 'closer_campaigns', 'str', { max: 2000 }),
      f('xferGroups', 'xfer_groups', 'str', { max: 2000 }),
      f('maxLevel', 'adaptive_max_level', 'num', { min: 0, max: 20 }),
      f('dropPct', 'adaptive_dropped_pct', 'num', { min: 0, max: 100 }),
      f('maxAttempts', 'max_attempts', 'int', { min: 0, max: 1000 }),
      f('amMessage', 'am_message_exten', 'str', { pattern: /^[A-Za-z0-9_/.-]{0,100}$/ }),
      f('currentLevel', 'current_dial_level', 'num', { readOnly: true })
    ],
    order: 'campaign_id'
  },
  lists: {
    table: 'lists', pk: 'list_id', uiKey: 'id', section: 'lists',
    fields: [
      f('id', 'list_id', 'str', { pattern: /^[0-9A-Za-z_-]{1,20}$/ }),
      f('name', 'list_name', 'str', { max: 255, required: true }),
      f('description', 'list_description', 'str', { max: 255 }),
      f('rtime', 'reset_time', 'str', { max: 100 }),
      f('callTime', 'call_time_id', 'str', { max: 50 }),
      f('active', 'active', 'yn'),
      f('campaign', 'campaign_id', 'str', { max: 20 }),
      f('lastCall', 'list_lastcalldate', 'date', { readOnly: true })
    ],
    computed: ['leadsCount'],
    order: 'list_id'
  },
  scripts: {
    table: 'scripts', pk: 'id', uiKey: 'id', section: 'scripts',
    fields: [f('id', 'id', 'str', { pattern: /^[A-Za-z0-9_-]{1,20}$/ }), f('name', 'name', 'str', { max: 255, required: true }), f('active', 'active', 'yn'),
      f('group', 'user_group', 'str', { max: 30 }), f('color', 'color', 'str', { pattern: /^#[0-9a-fA-F]{3,8}$/ }), f('text', 'text', 'str', { max: 65000 })],
    order: 'id'
  },
  filters: {
    table: 'lead_filters', pk: 'id', uiKey: 'id', section: 'filters',
    fields: [f('id', 'id', 'str', { pattern: /^[A-Za-z0-9_-]{1,20}$/ }), f('name', 'name', 'str', { max: 255, required: true }),
      f('group', 'user_group', 'str', { max: 30 }), f('rule', 'rule', 'str', { max: 4000 })],
    order: 'id'
  },
  inboundGroups: {
    table: 'inbound_groups', pk: 'group_id', uiKey: 'id', section: 'inbound',
    fields: [
      f('id', 'group_id', 'str', { pattern: /^[A-Za-z0-9_-]{2,30}$/ }), f('name', 'group_name', 'str', { max: 255, required: true }),
      f('active', 'active', 'yn'), f('color', 'group_color', 'str', { pattern: /^#[0-9a-fA-F]{3,8}$/ }),
      f('nextAgent', 'next_agent_call', 'str', { values: ['NEXT', 'NONE', 'longest_wait_time', 'random', 'fewest_calls', 'oldest_call_finish'] }),
      f('priority', 'queue_priority', 'int', { min: -99, max: 99 }),
      f('dropSeconds', 'drop_call_seconds', 'int', { min: 0, max: 7200 }),
      f('dropAction', 'drop_action', 'str', { values: ['HANGUP', 'VOICEMAIL', 'IN_GROUP'] }), f('dropTarget', 'drop_target', 'str', { max: 50 }),
      f('callTime', 'call_time_id', 'str', { max: 50 }),
      f('afterHoursAction', 'after_hours_action', 'str', { values: ['HANGUP', 'VOICEMAIL', 'IN_GROUP'] }), f('afterHoursTarget', 'after_hours_target', 'str', { max: 50 }),
      f('list', 'list_id', 'str', { max: 20 }), f('campaign', 'campaign_id', 'str', { max: 20 }), f('script', 'script_id', 'str', { max: 20 }),
      f('moh', 'moh', 'str', { max: 50 }), f('recording', 'recording', 'str', { values: ['NEVER', 'ALLCALLS'] })
    ],
    computed: ['queue'],
    order: 'group_id'
  },
  dids: {
    table: 'dids', pk: 'did_pattern', uiKey: 'id', section: 'inbound',
    fields: [
      f('id', 'did_pattern', 'str', { pattern: /^[0-9A-Za-z_+*#-]{2,30}$/ }), f('description', 'description', 'str', { max: 255, required: true }),
      f('active', 'active', 'yn'), f('group', 'group_id', 'str', { max: 30 }), f('route', 'route', 'str', { values: ['GROUP', 'AGENT', 'IVR', 'HANGUP'] }),
      f('user', 'user', 'str', { max: 20 }), f('menu', 'menu_id', 'str', { max: 30 }),
      f('fpg', 'filter_phone_group_id', 'str', { max: 30 }), f('fpgAction', 'filter_action', 'str', { values: ['HANGUP', 'GROUP', 'IVR'] })
    ],
    order: 'did_pattern'
  },
  callMenus: {
    table: 'call_menus', pk: 'menu_id', uiKey: 'id', section: 'inbound',
    fields: [
      f('id', 'menu_id', 'str', { pattern: /^[A-Za-z0-9_-]{2,30}$/ }), f('name', 'menu_name', 'str', { max: 255, required: true }),
      f('active', 'active', 'yn'), f('prompt', 'prompt', 'str', { max: 255 }), f('timeout', 'timeout', 'int', { min: 1, max: 120 }),
      f('routes', 'options_json', 'routes')
    ],
    computed: ['options'],
    order: 'menu_id'
  },
  fpgGroups: {
    table: 'filter_phone_groups', pk: 'id', uiKey: 'id', section: 'inbound',
    fields: [f('id', 'id', 'str', { pattern: ID }), f('name', 'name', 'str', { max: 255, required: true })],
    computed: ['numbers'],
    order: 'id'
  },
  remoteAgents: {
    table: 'remote_agents', pk: 'user', uiKey: 'user', section: 'remote_agents',
    fields: [
      f('user', 'user', 'str', { pattern: /^[A-Za-z0-9_.-]{2,20}$/ }), f('lines', 'lines', 'int', { min: 1, max: 50 }), f('server', 'server', 'str', { max: 30 }),
      f('conf', 'conf_exten', 'str', { pattern: /^[0-9]{0,20}$/ }), f('group', 'user_group', 'str', { max: 30 }),
      f('status', 'status', 'str', { values: ['ACTIVE', 'INACTIVE'] }), f('campaign', 'campaign_id', 'str', { max: 20 }),
      f('dialString', 'dial_string', 'str', { max: 255 })
    ],
    order: 'user'
  },
  extensionGroups: simple('extension_groups', 'remote_agents', [f('extensions', 'extensions', 'int', { min: 0 })]),
  punches: {
    table: 'timeclock', pk: 'id', uiKey: 'id', section: 'timeclock', minLevel: 7,
    fields: [f('id', 'id', 'str', { pattern: /^[A-Za-z0-9_-]{1,40}$/ }), f('user', 'user', 'str', { max: 20 }),
      f('in', 'punch_in', 'date'), f('out', 'punch_out', 'date')],
    order: 'punch_in'
  },

  // ---- Admin section -----------------------------------------------------
  'admin.callTimes': simple('call_times', 'admin', [f('start', 'start', 'str', { pattern: HHMM }), f('end', 'end', 'str', { pattern: HHMM }), f('active', 'active', 'yn')]),
  'admin.shifts': simple('shifts', 'admin', [f('start', 'start', 'str', { pattern: HHMM }), f('end', 'end', 'str', { pattern: HHMM }), f('weekdays', 'weekdays', 'str', { pattern: /^[0-6]{0,7}$/, default: '0123456' })]),
  'admin.phones': {
    table: 'phones', pk: 'id', uiKey: 'id', section: 'admin',
    fields: [f('id', 'id', 'str', { pattern: /^[A-Za-z0-9_.-]{2,20}$/ }), f('name', 'name', 'str', { max: 255, required: true }), f('server', 'server', 'str', { max: 30 }),
      f('status', 'status', 'str', { values: ['ACTIVE', 'INACTIVE', 'SUSPENDED'] }), f('protocol', 'protocol', 'str', { values: ['PJSIP', 'SIP', 'IAX2', 'Local', 'EXTERNAL'] }),
      f('dialString', 'dial_string', 'str', { max: 255 })],
    order: 'id'
  },
  'admin.templates': simple('templates', 'admin', [f('type', 'type', 'str', { max: 30 })]),
  'admin.carriers': {
    table: 'carriers', pk: 'id', uiKey: 'id', section: 'admin', minLevel: LEVEL_SYSTEM,
    fields: [f('id', 'id', 'str', { pattern: /^[A-Za-z0-9_-]{2,30}$/ }), f('name', 'name', 'str', { max: 255, required: true }),
      f('protocol', 'protocol', 'str', { values: ['PJSIP', 'SIP', 'IAX2', 'Local'] }), f('active', 'active', 'yn'),
      f('dialString', 'dial_string', 'str', { max: 255, pattern: /^$|^[A-Za-z0-9/_@.{}:+#*-]+$/ }), f('prefix', 'dial_prefix', 'str', { pattern: /^[0-9*#+]{0,20}$/ })],
    order: 'id'
  },
  'admin.servers': {
    table: 'servers', pk: 'id', uiKey: 'id', section: 'admin', minLevel: LEVEL_SYSTEM,
    fields: [f('id', 'id', 'str', { pattern: /^[A-Za-z0-9_-]{2,30}$/ }), f('name', 'name', 'str', { max: 255, required: true }),
      f('ip', 'ip', 'str', { pattern: /^[0-9a-fA-F.:]{0,64}$/ }), f('active', 'active', 'yn'), f('load', 'load', 'str', { readOnly: true })],
    order: 'id'
  },
  'admin.conferences': simple('conferences', 'admin', [f('server', 'server', 'str', { max: 30 })], /^[0-9]{3,20}$/),
  'admin.systemSettings': {
    table: 'system_settings', pk: 'id', uiKey: 'id', section: 'admin', minLevel: LEVEL_SYSTEM,
    fields: [f('id', 'id', 'str', { pattern: /^[A-Za-z0-9_.-]{1,60}$/ }), f('name', 'name', 'str', { max: 255, required: true }), f('value', 'value', 'str', { max: 2000 })],
    order: 'id'
  },
  'admin.screenLabels': simple('screen_labels', 'admin', [f('value', 'value', 'str', { max: 255 })]),
  'admin.screenColors': simple('screen_colors', 'admin', [f('value', 'value', 'str', { max: 255 })]),
  'admin.systemStatuses': {
    table: 'statuses', pk: 'id', uiKey: 'id', section: 'admin',
    fields: [f('id', 'id', 'str', { pattern: /^[A-Z0-9_]{1,10}$/i, upper: true }), f('name', 'name', 'str', { max: 100, required: true }), f('selectable', 'selectable', 'yn'),
      f('humanAnswered', 'human_answered', 'yn'), f('sale', 'sale', 'yn'), f('dnc', 'dnc', 'yn'), f('callback', 'callback', 'yn'), f('completed', 'completed', 'yn')],
    order: 'id'
  },
  'admin.statusGroups': simple('status_groups', 'admin', [f('statuses', 'statuses', 'str', { max: 1000 })]),
  'admin.cidGroups': simple('cid_groups', 'admin', [f('numbers', 'numbers', 'str', { max: 4000, pattern: /^[0-9,\s]*$/ })]),
  'admin.voicemail': simple('voicemail', 'admin', [f('server', 'server', 'str', { max: 30 }), f('active', 'active', 'yn'), f('email', 'email', 'str', { max: 255 })]),
  'admin.audioStore': simple('audio_store', 'admin', [f('date', 'date', 'str', { max: 30 })]),
  'admin.musicOnHold': simple('music_on_hold', 'admin', [f('active', 'active', 'yn')]),
  'admin.vmMessageGroups': simple('vm_message_groups', 'admin', [f('messages', 'messages', 'int', { min: 0 })]),
  'admin.settingsContainers': simple('settings_containers', 'admin', [f('entries', 'entries', 'int', { min: 0 }), f('content', 'content', 'str', { max: 65000 })]),
  'admin.ipLists': simple('ip_lists', 'admin', [f('entries', 'entries', 'int', { min: 0 }), f('ips', 'ips', 'str', { max: 4000, pattern: /^[0-9a-fA-F.:/,\s]*$/ })]),
  'admin.queueGroups': simple('queue_groups', 'admin', [f('active', 'active', 'yn'), f('ingroups', 'ingroups', 'str', { max: 1000 })]),

  // ---- Campaign configuration -------------------------------------------
  'campaignConfig.statuses': {
    table: 'campaign_statuses', pk: 'id', uiKey: 'id', section: 'campaigns',
    fields: [f('id', 'id', 'str', { pattern: /^[A-Z0-9_]{1,10}$/i, upper: true }), f('name', 'name', 'str', { max: 100, required: true }),
      f('campaign', 'campaign_id', 'str', { max: 20, default: '---ALL---' }), f('selectable', 'selectable', 'yn'), f('hotkey', 'hotkey', 'str', { max: 1 }),
      f('humanAnswer', 'human_answered', 'yn'), f('callback', 'callback', 'yn'), f('sale', 'sale', 'yn'), f('dnc', 'dnc', 'yn')],
    order: 'id'
  },
  'campaignConfig.hotkeys': simple('campaign_hotkeys', 'campaigns', [f('status', 'status', 'str', { max: 20 }), f('campaign', 'campaign_id', 'str', { max: 20, default: '---ALL---' })]),
  'campaignConfig.leadRecycle': {
    table: 'lead_recycle', pk: 'id', uiKey: 'id', section: 'campaigns',
    fields: [f('id', 'id', 'str', { pattern: ID }), f('name', 'name', 'str', { max: 255, required: true }), f('delay', 'attempt_delay', 'int', { min: 1, max: 100000 }),
      f('active', 'active', 'yn'), f('status', 'status', 'str', { pattern: /^[A-Z0-9_]{1,10}$/i, upper: true, default: 'NA' }),
      f('campaign', 'campaign_id', 'str', { max: 20, default: '---ALL---' }), f('maximum', 'attempt_maximum', 'int', { min: 1, max: 100 })],
    order: 'id'
  },
  'campaignConfig.autoAltDial': simple('auto_alt_dial', 'campaigns', [f('status', 'status', 'str', { max: 20 })]),
  'campaignConfig.listMix': {
    table: 'list_mix', pk: 'id', uiKey: 'id', section: 'campaigns',
    fields: [f('id', 'id', 'str', { pattern: ID }), f('campaign', 'campaign_id', 'str', { max: 20, required: true }), f('list', 'list_id', 'str', { max: 20, required: true }),
      f('ratio', 'ratio', 'int', { min: 0, max: 100 })],
    order: 'id'
  },
  'campaignConfig.pauseCodes': simple('pause_codes', 'campaigns', [f('billable', 'billable', 'yn'), f('campaign', 'campaign_id', 'str', { max: 20, default: '---ALL---' })], /^[A-Za-z0-9_]{1,10}$/),
  // Transfer presets (VICIdial "Presets"): numbers agents can transfer to from a campaign.
  'campaignConfig.presets': simple('campaign_presets', 'campaigns', [f('campaign', 'campaign_id', 'str', { max: 20, default: '---ALL---' }),
    f('number', 'preset_number', 'str', { pattern: /^[0-9*#+]{1,50}$/, required: true }), f('dtmf', 'preset_dtmf', 'str', { pattern: /^[0-9*#,]{0,50}$/ }),
    f('hide', 'preset_hide_number', 'yn', { default: 'N' })], /^[A-Za-z0-9_ -]{1,40}$/),
  'campaignConfig.acCid': {
    table: 'campaign_cids', pk: 'id', uiKey: 'id', section: 'campaigns',
    fields: [f('id', 'id', 'str', { pattern: ID }), f('campaign', 'campaign_id', 'str', { max: 20 }), f('name', 'name', 'str', { max: 100, required: true }),
      f('active', 'active', 'yn'), f('areacode', 'areacode', 'str', { pattern: /^[0-9]{0,10}$/ }), f('cid', 'outbound_cid', 'str', { pattern: /^[0-9]{0,20}$/ })],
    order: 'id'
  }
};

function simple(table, section, extra, idPattern = ID) {
  return {
    table, pk: 'id', uiKey: 'id', section,
    fields: [f('id', 'id', 'str', { pattern: idPattern }), f('name', 'name', 'str', { max: 255, required: true }), ...extra],
    order: 'id'
  };
}

for (const [key, r] of Object.entries(resources)) {
  r.key = key;
  r.minLevel = r.minLevel || LEVEL_ADMIN;
  r.byUi = Object.fromEntries(r.fields.map(x => [x.ui, x]));
  r.pkField = r.fields.find(x => x.db === r.pk);
}

module.exports = { resources, LEVEL_ADMIN, LEVEL_SYSTEM };
