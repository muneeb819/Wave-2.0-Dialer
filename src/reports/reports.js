'use strict';
// Historical and real-time reports, computed from call_log, agent_log,
// timeclock and the live tables. Aggregation happens in JavaScript so the same
// code works on MySQL, SQL Server and SQLite.
const { toDate, secondsBetween, formatStamp, startOfLocalDay, dayKey } = require('../lib/util');

const fmtDur = s => {
  s = Math.max(0, Math.round(Number(s) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
};
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0) + '%';

// Report names shown in the UI -> generator
const NAME_MAP = [
  [/real-?time|whiteboard/i, 'realtime'],
  [/server|system stats/i, 'servers'],
  [/by did|did report|did summary/i, 'did'],
  [/ivr/i, 'ivr'],
  [/service level/i, 'serviceLevel'],
  [/inbound.*hourly|hourly/i, 'hourly'],
  [/inbound|fronter|closer/i, 'inbound'],
  [/lists? pass|list.*status|statuses report|called counts|status list/i, 'listStatuses'],
  [/lead source/i, 'leadSource'],
  [/outbound|campaign/i, 'outbound'],
  [/timeclock|time sheet/i, 'timeclock'],
  [/agent time|single agent|status detail/i, 'agentTime'],
  [/team|user group/i, 'userGroup'],
  [/user stats/i, 'agentPerformance'],
  [/agent|performance|comparison/i, 'agentPerformance'],
  [/verm|enhanced/i, 'outbound']
];

function resolveReport(name) {
  for (const [re, key] of NAME_MAP) if (re.test(name)) return key;
  return 'outbound';
}

class Reports {
  constructor(knex, { timezone = 'UTC' } = {}) {
    this.knex = knex;
    this.tz = timezone;
  }

  range(query) {
    const now = new Date();
    let from = toDate(query.from), to = toDate(query.to);
    if (!from) from = new Date(startOfLocalDay(now, this.tz).getTime() - 6 * 86400000);
    if (!to) to = now;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(query.to || ''))) to = new Date(to.getTime() + 86400000 - 1);
    if (to - from > 370 * 86400000) from = new Date(to.getTime() - 370 * 86400000);
    return { from, to };
  }

  async calls(from, to, extra = q => q) {
    return extra(this.knex('call_log').where('call_date', '>=', from).where('call_date', '<=', to)).select('*');
  }

  async run(name, query = {}) {
    const key = resolveReport(name || query.report || '');
    const { from, to } = this.range(query);
    const out = await this[key]({ from, to, query, name });
    return { report: key, title: name || key, from: from.toISOString(), to: to.toISOString(), ...out };
  }

  async humanStatuses() {
    const rows = await this.knex('statuses').where('human_answered', 'Y').select('id');
    const camp = await this.knex('campaign_statuses').where('human_answered', 'Y').select('id');
    return new Set([...rows, ...camp].map(r => r.id));
  }
  async saleStatuses() {
    const rows = await this.knex('statuses').where('sale', 'Y').select('id');
    const camp = await this.knex('campaign_statuses').where('sale', 'Y').select('id');
    return new Set([...rows, ...camp].map(r => r.id));
  }

  // ---- outbound by campaign ----------------------------------------------
  async outbound({ from, to, query }) {
    const calls = await this.calls(from, to, q => { q.where('direction', 'OUT'); if (query.campaign) q.where('campaign_id', query.campaign); return q; });
    const sales = await this.saleStatuses();
    const by = new Map();
    for (const c of calls) {
      const r = by.get(c.campaign_id) || { name: c.campaign_id || '(none)', calls: 0, answered: 0, agent: 0, dropped: 0, talk: 0, sales: 0, na: 0, machines: 0 };
      r.calls++;
      if (c.answer_time) r.answered++;
      if (c.user) { r.agent++; r.talk += Number(c.talk_sec || 0); }
      if (c.status === 'DROP') r.dropped++;
      if (c.status === 'NA' || c.status === 'B') r.na++;
      if (c.status === 'AA' || c.status === 'A') r.machines++;
      if (sales.has(c.status)) r.sales++;
      by.set(c.campaign_id, r);
    }
    const rows = [...by.values()].map(r => ({ ...r, avgTalk: fmtDur(r.agent ? r.talk / r.agent : 0), answerRate: pct(r.answered, r.calls), dropRate: pct(r.dropped, r.answered), talk: fmtDur(r.talk) }));
    const tot = rows.reduce((a, r) => ({ calls: a.calls + r.calls, answered: a.answered + r.answered, dropped: a.dropped + r.dropped, sales: a.sales + r.sales }), { calls: 0, answered: 0, dropped: 0, sales: 0 });
    return {
      columns: [col('name', 'Campaign'), col('calls', 'Calls', 1), col('answered', 'Answered', 1), col('agent', 'To Agent', 1), col('dropped', 'Dropped', 1), col('na', 'No Ans/Busy', 1),
        col('machines', 'Machines', 1), col('sales', 'Sales', 1), col('avgTalk', 'Avg Talk', 1), col('answerRate', 'Answer %', 1), col('dropRate', 'Drop %', 1)],
      rows,
      metrics: [m('Total Calls', tot.calls), m('Answer Rate', pct(tot.answered, tot.calls)), m('Drop Rate', pct(tot.dropped, tot.answered)), m('Sales', tot.sales)],
      chart: dailyChart(calls, from, to, this.tz)
    };
  }

  // ---- inbound by in-group --------------------------------------------------
  async inbound({ from, to, query }) {
    const calls = await this.calls(from, to, q => { q.where('direction', 'IN'); if (query.ingroup) q.where('ingroup_id', query.ingroup); return q; });
    const by = new Map();
    for (const c of calls) {
      const r = by.get(c.ingroup_id) || { name: c.ingroup_id || '(no group)', calls: 0, answered: 0, dropped: 0, wait: 0, talk: 0, afterHours: 0 };
      r.calls++;
      if (c.user) { r.answered++; r.talk += Number(c.talk_sec || 0); r.wait += Number(c.queue_seconds || 0); }
      if (c.status === 'DROP') r.dropped++;
      if (c.status === 'AFTHRS') r.afterHours++;
      by.set(c.ingroup_id, r);
    }
    const rows = [...by.values()].map(r => ({ ...r, avgWait: fmtDur(r.answered ? r.wait / r.answered : 0), avgTalk: fmtDur(r.answered ? r.talk / r.answered : 0), answerRate: pct(r.answered, r.calls), dropRate: pct(r.dropped, r.calls) }));
    const tot = rows.reduce((a, r) => ({ calls: a.calls + r.calls, answered: a.answered + r.answered, dropped: a.dropped + r.dropped }), { calls: 0, answered: 0, dropped: 0 });
    return {
      columns: [col('name', 'In-Group'), col('calls', 'Calls', 1), col('answered', 'Answered', 1), col('dropped', 'Abandoned', 1), col('afterHours', 'After Hours', 1),
        col('avgWait', 'Avg Wait', 1), col('avgTalk', 'Avg Talk', 1), col('answerRate', 'Answer %', 1), col('dropRate', 'Abandon %', 1)],
      rows,
      metrics: [m('Inbound Calls', tot.calls), m('Answered', tot.answered), m('Abandon Rate', pct(tot.dropped, tot.calls)), m('In-Groups', rows.length)],
      chart: dailyChart(calls, from, to, this.tz)
    };
  }

  async serviceLevel({ from, to }) {
    const calls = await this.calls(from, to, q => q.where('direction', 'IN'));
    const by = new Map();
    for (const c of calls) {
      const r = by.get(c.ingroup_id) || { name: c.ingroup_id || '(no group)', calls: 0, s20: 0, s30: 0, s60: 0, s90: 0, longest: 0 };
      r.calls++;
      if (c.user) {
        const w = Number(c.queue_seconds || 0);
        if (w <= 20) r.s20++; if (w <= 30) r.s30++; if (w <= 60) r.s60++; if (w <= 90) r.s90++;
        r.longest = Math.max(r.longest, w);
      }
      by.set(c.ingroup_id, r);
    }
    const rows = [...by.values()].map(r => ({ name: r.name, calls: r.calls, sl20: pct(r.s20, r.calls), sl30: pct(r.s30, r.calls), sl60: pct(r.s60, r.calls), sl90: pct(r.s90, r.calls), longest: fmtDur(r.longest) }));
    const total = rows.reduce((a, r) => a + r.calls, 0);
    const s20 = [...by.values()].reduce((a, r) => a + r.s20, 0);
    return {
      columns: [col('name', 'In-Group'), col('calls', 'Calls', 1), col('sl20', '<=20s', 1), col('sl30', '<=30s', 1), col('sl60', '<=60s', 1), col('sl90', '<=90s', 1), col('longest', 'Longest Wait', 1)],
      rows, metrics: [m('Inbound Calls', total), m('Service Level 20s', pct(s20, total))], chart: dailyChart(calls, from, to, this.tz)
    };
  }

  async did({ from, to }) {
    const calls = await this.calls(from, to, q => q.where('direction', 'IN'));
    const dids = await this.knex('dids').select('did_pattern', 'description');
    const desc = Object.fromEntries(dids.map(d => [d.did_pattern, d.description]));
    const by = new Map();
    for (const c of calls) {
      const r = by.get(c.did) || { name: c.did || '(none)', description: desc[c.did] || '', calls: 0, answered: 0, dropped: 0 };
      r.calls++; if (c.user) r.answered++; if (c.status === 'DROP') r.dropped++;
      by.set(c.did, r);
    }
    const rows = [...by.values()].map(r => ({ ...r, answerRate: pct(r.answered, r.calls) }));
    return {
      columns: [col('name', 'DID'), col('description', 'Description'), col('calls', 'Calls', 1), col('answered', 'Answered', 1), col('dropped', 'Abandoned', 1), col('answerRate', 'Answer %', 1)],
      rows, metrics: [m('DIDs', rows.length), m('Calls', calls.length)], chart: dailyChart(calls, from, to, this.tz)
    };
  }

  async ivr({ from, to }) {
    const calls = await this.calls(from, to, q => q.where('direction', 'IN'));
    const by = new Map();
    for (const c of calls) { by.set(c.status, (by.get(c.status) || 0) + 1); }
    const rows = [...by.entries()].map(([status, n]) => ({ name: status || '(none)', calls: n, share: pct(n, calls.length) }));
    return { columns: [col('name', 'Final Status'), col('calls', 'Calls', 1), col('share', 'Share', 1)], rows, metrics: [m('Inbound Calls', calls.length), m('IVR Exits', by.get('IVRXIT') || 0)], chart: dailyChart(calls, from, to, this.tz) };
  }

  async hourly({ from, to, query }) {
    const calls = await this.calls(from, to, q => { if (query.direction) q.where('direction', query.direction); return q; });
    const hours = Array.from({ length: 24 }, (_, h) => ({ name: String(h).padStart(2, '0') + ':00', calls: 0, answered: 0, dropped: 0, talk: 0 }));
    for (const c of calls) {
      const h = Number(formatStamp(c.call_date, this.tz).slice(11, 13));
      const r = hours[h];
      r.calls++; if (c.user) { r.answered++; r.talk += Number(c.talk_sec || 0); } if (c.status === 'DROP') r.dropped++;
    }
    const rows = hours.map(r => ({ ...r, avgTalk: fmtDur(r.answered ? r.talk / r.answered : 0), answerRate: pct(r.answered, r.calls) }));
    return {
      columns: [col('name', 'Hour'), col('calls', 'Calls', 1), col('answered', 'To Agent', 1), col('dropped', 'Dropped', 1), col('avgTalk', 'Avg Talk', 1), col('answerRate', 'Answer %', 1)],
      rows, metrics: [m('Calls', calls.length), m('Busiest Hour', rows.reduce((a, r) => (r.calls > a.calls ? r : a), rows[0]).name)],
      chart: { labels: rows.map(r => r.name), values: rows.map(r => r.calls) }
    };
  }

  async listStatuses({ query }) {
    const k = this.knex;
    const q = k('leads').select('list_id', 'status').count({ n: '*' }).groupBy('list_id', 'status');
    if (query.list) q.where('list_id', query.list);
    const counts = await q;
    const lists = await k('lists').select('list_id', 'list_name', 'campaign_id');
    const names = Object.fromEntries(lists.map(l => [l.list_id, l]));
    const rows = counts.map(c => ({ name: String(c.list_id), listName: names[c.list_id]?.list_name || '', campaign: names[c.list_id]?.campaign_id || '', status: c.status, leads: Number(c.n) }))
      .sort((a, b) => a.name.localeCompare(b.name) || b.leads - a.leads);
    const total = rows.reduce((a, r) => a + r.leads, 0);
    rows.forEach(r => { r.share = pct(r.leads, total); });
    return { columns: [col('name', 'List'), col('listName', 'List Name'), col('campaign', 'Campaign'), col('status', 'Status'), col('leads', 'Leads', 1), col('share', 'Share', 1)], rows, metrics: [m('Leads', total), m('Lists', lists.length)], chart: null };
  }

  async leadSource({ from, to }) {
    const calls = await this.calls(from, to, q => q.where('direction', 'OUT'));
    const leadIds = [...new Set(calls.map(c => c.lead_id).filter(Boolean))].slice(0, 20000);
    const leads = [];
    for (let i = 0; i < leadIds.length; i += 500) leads.push(...await this.knex('leads').whereIn('lead_id', leadIds.slice(i, i + 500)).select('lead_id', 'source_id', 'vendor_lead_code'));
    const src = Object.fromEntries(leads.map(l => [String(l.lead_id), l.source_id || '(none)']));
    const sales = await this.saleStatuses();
    const by = new Map();
    for (const c of calls) {
      const key = src[String(c.lead_id)] || '(none)';
      const r = by.get(key) || { name: key, calls: 0, contacts: 0, sales: 0 };
      r.calls++; if (c.user) r.contacts++; if (sales.has(c.status)) r.sales++;
      by.set(key, r);
    }
    const rows = [...by.values()].map(r => ({ ...r, conversion: pct(r.sales, r.contacts) }));
    return { columns: [col('name', 'Source'), col('calls', 'Calls', 1), col('contacts', 'Contacts', 1), col('sales', 'Sales', 1), col('conversion', 'Conversion', 1)], rows, metrics: [m('Sources', rows.length)], chart: null };
  }

  // ---- agents -----------------------------------------------------------------
  async agentLog(from, to, query) {
    const q = this.knex('agent_log').where('event_time', '>=', from).where('event_time', '<=', to);
    if (query.user) q.where('user', query.user);
    if (query.group) q.where('user_group', query.group);
    return q.select('*');
  }

  async agentPerformance({ from, to, query }) {
    const logs = await this.agentLog(from, to, query);
    const calls = await this.calls(from, to, q => { q.whereNot('user', ''); if (query.user) q.where('user', query.user); return q; });
    const users = await this.knex('users').select('user', 'full_name', 'user_group');
    const names = Object.fromEntries(users.map(u => [u.user, u]));
    const sales = await this.saleStatuses();
    const by = new Map();
    const get = u => by.get(u) || by.set(u, { user: u, name: names[u]?.full_name || '', group: names[u]?.user_group || '', calls: 0, sales: 0, talk: 0, wait: 0, pause: 0, dispo: 0 }).get(u);
    for (const l of logs) { const r = get(l.user); r.talk += Number(l.talk_sec || 0); r.wait += Number(l.wait_sec || 0); r.pause += Number(l.pause_sec || 0); r.dispo += Number(l.dispo_sec || 0); }
    for (const c of calls) { const r = get(c.user); r.calls++; if (sales.has(c.status)) r.sales++; }
    const rows = [...by.values()].map(r => ({
      name: r.user, fullName: r.name, group: r.group, calls: r.calls, sales: r.sales, talk: fmtDur(r.talk), wait: fmtDur(r.wait), pause: fmtDur(r.pause), dispo: fmtDur(r.dispo),
      login: fmtDur(r.talk + r.wait + r.pause + r.dispo), avgTalk: fmtDur(r.calls ? r.talk / r.calls : 0), conversion: pct(r.sales, r.calls), _talk: r.talk
    })).sort((a, b) => b.calls - a.calls);
    const totCalls = rows.reduce((a, r) => a + r.calls, 0), totSales = rows.reduce((a, r) => a + r.sales, 0);
    return {
      columns: [col('name', 'User'), col('fullName', 'Full Name'), col('group', 'Group'), col('calls', 'Calls', 1), col('sales', 'Sales', 1), col('talk', 'Talk', 1), col('wait', 'Wait', 1),
        col('pause', 'Pause', 1), col('dispo', 'Dispo', 1), col('login', 'Login Time', 1), col('avgTalk', 'Avg Talk', 1), col('conversion', 'Conversion', 1)],
      rows: rows.map(({ _talk, ...r }) => r),
      metrics: [m('Agents', rows.length), m('Calls', totCalls), m('Sales', totSales), m('Conversion', pct(totSales, totCalls))],
      chart: { labels: rows.slice(0, 20).map(r => r.name), values: rows.slice(0, 20).map(r => r.calls) }
    };
  }

  async agentTime({ from, to, query }) {
    const logs = await this.agentLog(from, to, query);
    const by = new Map();
    const codes = new Set();
    for (const l of logs) {
      const r = by.get(l.user) || { name: l.user, talk: 0, wait: 0, pause: 0, dispo: 0, cycles: 0, codes: {} };
      r.talk += Number(l.talk_sec || 0); r.wait += Number(l.wait_sec || 0); r.pause += Number(l.pause_sec || 0); r.dispo += Number(l.dispo_sec || 0);
      if (l.status) r.cycles++;
      const code = l.sub_status || '';
      if (Number(l.pause_sec || 0) > 0 && code) { r.codes[code] = (r.codes[code] || 0) + Number(l.pause_sec); codes.add(code); }
      by.set(l.user, r);
    }
    const codeList = [...codes].sort();
    const rows = [...by.values()].map(r => {
      const row = { name: r.name, calls: r.cycles, login: fmtDur(r.talk + r.wait + r.pause + r.dispo), wait: fmtDur(r.wait), talk: fmtDur(r.talk), dispo: fmtDur(r.dispo), pause: fmtDur(r.pause) };
      for (const c of codeList) row['p_' + c] = fmtDur(r.codes[c] || 0);
      return row;
    });
    return {
      columns: [col('name', 'User'), col('calls', 'Calls', 1), col('login', 'Login', 1), col('wait', 'Wait', 1), col('talk', 'Talk', 1), col('dispo', 'Dispo', 1), col('pause', 'Pause', 1), ...codeList.map(c => col('p_' + c, c, 1))],
      rows, metrics: [m('Agents', rows.length), m('Pause Codes', codeList.length)], chart: null
    };
  }

  async userGroup({ from, to }) {
    const logs = await this.agentLog(from, to, {});
    const calls = await this.calls(from, to, q => q.whereNot('user', ''));
    const sales = await this.saleStatuses();
    const by = new Map();
    const get = g => by.get(g) || by.set(g, { name: g || '(none)', agents: new Set(), calls: 0, sales: 0, talk: 0, login: 0 }).get(g);
    for (const l of logs) { const r = get(l.user_group); r.agents.add(l.user); r.talk += Number(l.talk_sec || 0); r.login += Number(l.talk_sec || 0) + Number(l.wait_sec || 0) + Number(l.pause_sec || 0) + Number(l.dispo_sec || 0); }
    for (const c of calls) { const r = get(c.user_group); r.calls++; if (sales.has(c.status)) r.sales++; }
    const rows = [...by.values()].map(r => ({ name: r.name, agents: r.agents.size, calls: r.calls, sales: r.sales, talk: fmtDur(r.talk), login: fmtDur(r.login), conversion: pct(r.sales, r.calls) }));
    return { columns: [col('name', 'User Group'), col('agents', 'Agents', 1), col('calls', 'Calls', 1), col('sales', 'Sales', 1), col('talk', 'Talk', 1), col('login', 'Login', 1), col('conversion', 'Conversion', 1)], rows, metrics: [m('Groups', rows.length)], chart: null };
  }

  async timeclock({ from, to, query }) {
    const q = this.knex('timeclock').where('punch_in', '>=', from).where('punch_in', '<=', to);
    if (query.user) q.where('user', query.user);
    const punches = await q.select('*').orderBy('punch_in');
    const users = await this.knex('users').select('user', 'full_name', 'user_group');
    const names = Object.fromEntries(users.map(u => [u.user, u]));
    const now = new Date();
    const detail = query.detail === '1';
    if (detail) {
      const rows = punches.map(p => ({ name: p.user, fullName: names[p.user]?.full_name || '', in: formatStamp(p.punch_in, this.tz), out: p.punch_out ? formatStamp(p.punch_out, this.tz) : 'OPEN', hours: (secondsBetween(p.punch_in, p.punch_out || now) / 3600).toFixed(2) }));
      return { columns: [col('name', 'User'), col('fullName', 'Full Name'), col('in', 'Clock In'), col('out', 'Clock Out'), col('hours', 'Hours', 1)], rows, metrics: [m('Punches', rows.length)], chart: null };
    }
    const by = new Map();
    for (const p of punches) {
      const r = by.get(p.user) || { name: p.user, fullName: names[p.user]?.full_name || '', group: names[p.user]?.user_group || '', shifts: 0, seconds: 0, open: 'N', first: p.punch_in, last: p.punch_out };
      r.shifts++; r.seconds += secondsBetween(p.punch_in, p.punch_out || now); if (!p.punch_out) r.open = 'Y'; r.last = p.punch_out || r.last;
      by.set(p.user, r);
    }
    const rows = [...by.values()].map(r => ({ name: r.name, fullName: r.fullName, group: r.group, shifts: r.shifts, hours: (r.seconds / 3600).toFixed(2), open: r.open, first: formatStamp(r.first, this.tz), last: r.last ? formatStamp(r.last, this.tz) : '' }));
    return {
      columns: [col('name', 'User'), col('fullName', 'Full Name'), col('group', 'Group'), col('shifts', 'Shifts', 1), col('hours', 'Hours', 1), col('open', 'Clocked In'), col('first', 'First Punch'), col('last', 'Last Punch')],
      rows, metrics: [m('Users', rows.length), m('Total Hours', rows.reduce((a, r) => a + Number(r.hours), 0).toFixed(1)), m('Clocked In Now', rows.filter(r => r.open === 'Y').length)], chart: null
    };
  }

  async servers() {
    const rows = (await this.knex('servers').select('*')).map(s => ({ name: s.id, description: s.name, ip: s.ip, channels: Number(s.channels || 0), agents: Number(s.agents || 0), load: (s.load || '0') + '%', cpu: s.cpu, disk: s.disk, ami: s.ami_state || '', heartbeat: s.heartbeat_at ? formatStamp(s.heartbeat_at, this.tz) : '' }));
    return { columns: [col('name', 'Server'), col('description', 'Description'), col('ip', 'IP'), col('channels', 'Channels', 1), col('agents', 'Agents', 1), col('load', 'Load', 1), col('cpu', 'CPU', 1), col('disk', 'Disk', 1), col('ami', 'Telephony'), col('heartbeat', 'Heartbeat')], rows, metrics: [m('Servers', rows.length)], chart: null };
  }

  // ---- real time -----------------------------------------------------------
  async realtime() {
    const live = await this.live();
    const rows = live.agents.map(a => ({ name: a.user, fullName: a.name, campaign: a.campaign, status: a.status + (a.pauseCode ? ' ' + a.pauseCode : ''), time: a.time, calls: a.calls, phone: a.phone + ' (' + a.phoneState + ')', customer: a.customer }));
    return {
      columns: [col('name', 'User'), col('fullName', 'Name'), col('campaign', 'Campaign'), col('status', 'Status'), col('time', 'MM:SS', 1), col('calls', 'Calls', 1), col('phone', 'Phone'), col('customer', 'Customer')],
      rows,
      metrics: [m('Agents Logged In', live.summary.agents), m('Ready', live.summary.ready), m('In Call', live.summary.incall), m('Paused', live.summary.paused), m('Calls Ringing', live.summary.ringing), m('Calls Waiting', live.summary.waiting)],
      chart: null,
      live
    };
  }

  async live() {
    const k = this.knex;
    const now = new Date();
    const agents = await k('live_agents').select('*').orderBy('user');
    const users = await k('users').whereIn('user', agents.map(a => a.user).concat(['-'])).select('user', 'full_name');
    const names = Object.fromEntries(users.map(u => [u.user, u.full_name]));
    const calls = await k('auto_calls').select('*').orderBy('call_time');
    const byCall = Object.fromEntries(calls.map(c => [c.call_id, c]));
    const campaigns = await k('campaigns').where('active', 'Y').select('*');
    const hopper = await k('hopper').select('campaign_id').count({ n: '*' }).groupBy('campaign_id');
    const hop = Object.fromEntries(hopper.map(h => [h.campaign_id, Number(h.n)]));
    const day = dayKey(now, this.tz);
    const stats = await k('dial_stats').where('day', day);
    const st = Object.fromEntries(stats.map(s => [s.campaign_id, s]));
    const agentRows = agents.map(a => ({
      user: a.user, name: names[a.user] || '', campaign: a.campaign_id, status: a.status, pauseCode: a.pause_code || '', time: fmtDur(secondsBetween(a.last_state_change, now)),
      seconds: secondsBetween(a.last_state_change, now), calls: Number(a.calls_today || 0), phone: a.phone || (a.remote === 'Y' ? 'REMOTE' : ''), phoneState: a.phone_state,
      ingroup: a.ingroup_id || '', customer: a.call_id && byCall[a.call_id] ? byCall[a.call_id].phone_number : '', remote: a.remote === 'Y'
    }));
    const callRows = calls.map(c => ({
      callId: c.call_id, direction: c.direction, status: c.status, campaign: c.campaign_id, ingroup: c.ingroup_id, phone: c.phone_number, user: c.user, did: c.did,
      seconds: secondsBetween(c.queue_time || c.call_time, now), priority: Number(c.queue_priority || 0)
    }));
    const campaignRows = campaigns.map(c => {
      const s = st[c.campaign_id] || {};
      return {
        id: c.campaign_id, name: c.campaign_name, dialMethod: c.dial_method, level: Number(c.current_dial_level ?? c.auto_dial_level), hopper: hop[c.campaign_id] || 0,
        agents: agentRows.filter(a => a.campaign === c.campaign_id).length, calls: Number(s.calls || 0), answers: Number(s.answers || 0), drops: Number(s.drops || 0),
        dropPct: pct(Number(s.drops || 0), Number(s.answers || 0))
      };
    });
    return {
      at: now.toISOString(),
      agents: agentRows,
      calls: callRows,
      campaigns: campaignRows,
      summary: {
        agents: agentRows.length,
        ready: agentRows.filter(a => a.status === 'READY' || a.status === 'CLOSER').length,
        incall: agentRows.filter(a => a.status === 'INCALL').length,
        paused: agentRows.filter(a => a.status === 'PAUSED').length,
        dispo: agentRows.filter(a => a.status === 'DISPO').length,
        ringing: callRows.filter(c => c.status === 'SENT' || c.status === 'RINGING').length,
        waiting: callRows.filter(c => c.status === 'QUEUE' || c.status === 'LIVE').length
      }
    };
  }
}

function col(key, label, num = 0) { return { key, label, num: Boolean(num) }; }
function m(label, value) { return { label, value: String(value) }; }

function dailyChart(calls, from, to, tz) {
  const days = [];
  for (let t = from.getTime(); t <= to.getTime() && days.length < 62; t += 86400000) days.push(dayKey(new Date(t), tz));
  const key = dayKey(to, tz);
  if (!days.includes(key)) days.push(key);
  const counts = Object.fromEntries(days.map(d => [d, 0]));
  for (const c of calls) { const d = dayKey(c.call_date, tz); if (d in counts) counts[d]++; }
  return { labels: days, values: days.map(d => counts[d]) };
}

module.exports = { Reports, resolveReport, fmtDur };
