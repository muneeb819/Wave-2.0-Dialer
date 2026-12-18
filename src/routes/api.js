'use strict';
const express = require('express');
const multer = require('multer');
const fs = require('node:fs');
const path = require('node:path');
const groups = require('../auth/groups');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { resources } = require('../resources/registry');
const { requireLevel } = require('../auth/sessions');
const { httpError, digits, formatStamp, toDate } = require('../lib/util');

// Levels follow VICIdial: 1-6 agents, 7 managers (reports, real-time),
// 8 administrators, 9 system administrators.
const AGENT = 1, MANAGER = 7, ADMIN = 8;

function buildApi({ knex, config, sessions, service, leads, engine, reports, bus, audit }) {
  const r = express.Router();
  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const ip = req => (req.ip || '').slice(0, 64);

  // ---- auth ------------------------------------------------------------------
  const loginLimiter = rateLimit({
    windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, skipSuccessfulRequests: true,
    keyGenerator: req => `${ipKeyGenerator(req.ip || '')}|${String(req.body?.username || '').toLowerCase().slice(0, 20)}`,
    message: { error: 'Too many login attempts. Try again in a few minutes.' }
  });

  r.post('/auth/login', loginLimiter, wrap(async (req, res) => {
    const { username, password } = req.body || {};
    const { token, user } = await sessions.login(username, password, { ip: ip(req), userAgent: req.get('user-agent') || '' });
    res.cookie(config.session.cookieName, token, {
      httpOnly: true, sameSite: 'strict', secure: config.session.secureCookie, path: '/', maxAge: config.session.ttlHours * 3600 * 1000
    });
    res.json({ user });
  }));

  r.post('/auth/logout', wrap(async (req, res) => {
    await sessions.logout(req.cookies?.[config.session.cookieName]);
    res.clearCookie(config.session.cookieName, { path: '/' });
    res.json({ ok: true });
  }));

  r.get('/auth/me', (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
    res.json({ user: req.user });
  });

  // Everything below requires a session.
  r.use((req, res, next) => (req.user ? next() : next(httpError(401, 'Please sign in.'))));

  // User group policy: load the caller's group once per request and apply its IP lists.
  r.use(wrap(async (req, res, next) => {
    req.group = await knex('user_groups').where('id', req.user.group).first() || null;
    if (req.group && !(await groups.ipAllowed(knex, req.group.api_ip_list, req.ip))) throw httpError(403, 'API access is not allowed from your network.');
    const agentPath = req.path.startsWith('/agent/') || req.path.startsWith('/timeclock/');
    if (!agentPath && req.group && !(await groups.ipAllowed(knex, req.group.admin_ip_list, req.ip))) throw httpError(403, 'Admin access is not allowed from your network.');
    next();
  }));

  // Admin viewable groups / call times: managers only see the user groups and call times their group allows.
  const scopeRows = (req, key, rows) => {
    const viewGroups = groups.adminGroupFilter(req.group);
    if (key === 'users' && viewGroups) return rows.filter(row => viewGroups.includes(row.group));
    if (key === 'groups' && viewGroups) return rows.filter(row => viewGroups.includes(row.id));
    if (key === 'admin.callTimes' && req.group && !groups.listAllows(req.group.admin_viewable_call_times || '---ALL---', '__none__')) {
      const ids = groups.words(req.group.admin_viewable_call_times);
      return rows.filter(row => ids.includes(row.id));
    }
    return rows;
  };
  const assertUserInScope = async (req, key, id, body) => {
    if (key !== 'users') return;
    const viewGroups = groups.adminGroupFilter(req.group);
    if (!viewGroups) return;
    const existing = id ? await knex('users').where('user', id).first() : null;
    if (existing && !viewGroups.includes(existing.user_group)) throw httpError(403, 'That user is outside the user groups you can manage.');
    if (body && body.group !== undefined && !viewGroups.includes(String(body.group))) throw httpError(403, 'You cannot put users into group ' + body.group + '.');
  };

  // ---- admin bootstrap: the whole UI state in one request --------------------
  r.get('/bootstrap', requireLevel(MANAGER), wrap(async (req, res) => {
    const state = { admin: {}, campaignConfig: {} };
    for (const key of Object.keys(resources)) {
      const rows = scopeRows(req, key, await service.list(key));
      if (key.startsWith('admin.')) state.admin[key.slice(6)] = rows;
      else if (key.startsWith('campaignConfig.')) state.campaignConfig[key.slice(15)] = rows;
      else state[key] = rows;
    }
    state.servers = await serverRows(knex);
    state.leads = [];
    state.dnc = [];
    const dncCount = Number((await knex('dnc').count({ n: '*' }).first()).n);
    const leadCount = Number((await knex('leads').count({ n: '*' }).first()).n);
    res.json({ state, me: req.user, counts: { dnc: dncCount, leads: leadCount }, telephony: engine.driver.status(), timezone: config.timezone });
  }));

  // ---- generic collections -------------------------------------------------------
  const keyOk = key => { if (!resources[key]) throw httpError(404, 'Unknown collection.'); return key; };
  r.get('/collections/:key', requireLevel(MANAGER), wrap(async (req, res) => res.json({ rows: scopeRows(req, req.params.key, await service.list(keyOk(req.params.key))) })));
  r.post('/collections/:key', requireLevel(ADMIN), wrap(async (req, res) => {
    await assertUserInScope(req, keyOk(req.params.key), null, { group: req.body?.group ?? '' });
    res.status(201).json({ row: await service.create(req.params.key, req.body || {}, actor(req)) });
  }));
  r.put('/collections/:key/:id', requireLevel(ADMIN), wrap(async (req, res) => {
    await assertUserInScope(req, keyOk(req.params.key), req.params.id, req.body || {});
    res.json({ row: await service.update(req.params.key, req.params.id, req.body || {}, actor(req)) });
  }));
  r.delete('/collections/:key/:id', requireLevel(ADMIN), wrap(async (req, res) => {
    await assertUserInScope(req, keyOk(req.params.key), req.params.id, null);
    await service.remove(req.params.key, req.params.id, actor(req)); res.json({ ok: true });
  }));

  // Timeclock punches for managers (level 7) use the same collection API.
  r.post('/timeclock/punch', requireLevel(AGENT), wrap(async (req, res) => {
    const user = req.user.level >= MANAGER && req.body?.user ? String(req.body.user) : req.user.user;
    const open = await knex('timeclock').where({ user }).whereNull('punch_out').first();
    const now = new Date();
    if (open) {
      await knex('timeclock').where('id', open.id).update({ punch_out: now });
      await audit(actor(req), 'timeclock', 'OUT', user, '');
      return res.json({ user, state: 'OUT', in: toDate(open.punch_in).toISOString(), out: now.toISOString() });
    }
    const id = 'P-' + now.getTime().toString(36) + Math.random().toString(36).slice(2, 6);
    await knex('timeclock').insert({ id, user, punch_in: now, ip: ip(req) });
    await audit(actor(req), 'timeclock', 'IN', user, '');
    res.json({ user, state: 'IN', in: now.toISOString() });
  }));

  r.post('/groups/bulk-change', requireLevel(ADMIN), wrap(async (req, res) => {
    const from = String(req.body?.from || ''), to = String(req.body?.to || '');
    if (!from || !to || from === to) throw httpError(400, 'Choose two different groups.');
    if (!(await knex('user_groups').where('id', to).first())) throw httpError(400, 'Unknown destination group.');
    const moved = await knex('users').where('user_group', from).where('user_level', '<=', req.user.level).update({ user_group: to, updated_at: new Date() });
    await audit(actor(req), 'user_groups', 'BULK', `${from}->${to}`, String(moved));
    res.json({ moved });
  }));

  // ---- filter phone groups ---------------------------------------------------
  r.get('/fpg/:id/numbers', requireLevel(MANAGER), wrap(async (req, res) => {
    res.json({ rows: await knex('filter_phone_numbers').where('group_id', req.params.id).orderBy('phone_number').limit(5000) });
  }));
  r.post('/fpg/:id/numbers', requireLevel(ADMIN), wrap(async (req, res) => {
    const group = await knex('filter_phone_groups').where('id', req.params.id).first();
    if (!group) throw httpError(404, 'Filter phone group not found.');
    const number = digits(req.body?.number);
    if (number.length < 3 || number.length > 18) throw httpError(400, 'Enter a valid phone number.');
    if (await knex('filter_phone_numbers').where({ group_id: group.id, phone_number: number }).first()) throw httpError(409, 'Number already in group.');
    await knex('filter_phone_numbers').insert({ group_id: group.id, phone_number: number, description: String(req.body?.description || '').slice(0, 255) });
    await audit(actor(req), 'inbound', 'FPG_ADD', group.id, number);
    res.status(201).json({ ok: true });
  }));
  r.delete('/fpg/:id/numbers/:number', requireLevel(ADMIN), wrap(async (req, res) => {
    await knex('filter_phone_numbers').where({ group_id: req.params.id, phone_number: digits(req.params.number) }).delete();
    res.json({ ok: true });
  }));

  // ---- leads, lead loading, DNC, callbacks --------------------------------------
  r.get('/leads', requireLevel(MANAGER), wrap(async (req, res) => res.json(await leads.search(req.query))));
  r.get('/leads/:id', requireLevel(MANAGER), wrap(async (req, res) => res.json(await leads.get(idParam(req.params.id)))));
  r.post('/leads', requireLevel(ADMIN), wrap(async (req, res) => res.status(201).json({ lead: await leads.create(req.body || {}, actor(req)) })));
  r.put('/leads/:id', requireLevel(ADMIN), wrap(async (req, res) => res.json({ lead: await leads.update(idParam(req.params.id), req.body || {}, actor(req)) })));
  r.delete('/leads/:id', requireLevel(9), wrap(async (req, res) => { await leads.remove(idParam(req.params.id), actor(req)); res.json({ ok: true }); }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.uploads.maxLeadFileMb * 1024 * 1024, files: 1 } });
  r.post('/leads/import', requireLevel(ADMIN), upload.single('file'), wrap(async (req, res) => {
    if (!req.file) throw httpError(400, 'Choose a lead file to upload.');
    const b = req.body || {};
    const result = await leads.import(req.file.buffer, {
      listId: String(b.list || ''), delimiter: b.delimiter, duplicates: b.duplicates === 'update' ? 'update' : 'skip', status: b.status || 'NEW',
      dupScope: ['list', 'campaign', 'system', 'none'].includes(b.dupScope) ? b.dupScope : 'list', dncCheck: b.dncCheck !== 'N', phoneCode: b.phoneCode || ''
    }, actor(req));
    res.json(result);
  }));

  r.get('/dnc', requireLevel(MANAGER), wrap(async (req, res) => res.json(await leads.dncList(req.query))));
  r.post('/dnc', requireLevel(ADMIN), wrap(async (req, res) => res.status(201).json(await leads.dncAdd(req.body || {}, actor(req)))));
  r.delete('/dnc/:phone', requireLevel(ADMIN), wrap(async (req, res) => { await leads.dncRemove(req.params.phone, String(req.query.campaign || ''), actor(req)); res.json({ ok: true }); }));

  r.get('/callbacks', requireLevel(MANAGER), wrap(async (req, res) => {
    const q = knex('callbacks').orderBy('callback_time', 'asc').limit(500);
    if (req.query.status) q.where('status', String(req.query.status).toUpperCase()); else q.whereIn('status', ['ACTIVE', 'LIVE']);
    const rows = await q;
    res.json({ rows: rows.map(c => ({ id: String(c.callback_id), lead: String(c.lead_id), campaign: c.campaign_id, user: c.user, recipient: c.recipient, status: c.status, when: formatStamp(c.callback_time, config.timezone), comments: c.comments })) });
  }));

  r.get('/hopper/:campaign', requireLevel(MANAGER), wrap(async (req, res) => {
    const rows = await knex('hopper').leftJoin('leads', 'leads.lead_id', 'hopper.lead_id').where('hopper.campaign_id', req.params.campaign)
      .select('hopper.*', 'leads.phone_number', 'leads.status as lead_status').orderBy('hopper.priority', 'desc').orderBy('hopper.hopper_id').limit(500);
    res.json({ rows: rows.map(h => ({ lead: String(h.lead_id), list: h.list_id, phone: h.phone_number, status: h.lead_status, priority: h.priority, source: h.source })) });
  }));
  r.post('/hopper/:campaign/reset', requireLevel(ADMIN), wrap(async (req, res) => {
    const n = await engine.hopper.clearCampaign(req.params.campaign);
    const c = await knex('campaigns').where('campaign_id', req.params.campaign).first();
    const fill = c ? await engine.hopper.fill(c) : null;
    res.json({ cleared: n, fill });
  }));

  r.post('/lists/:id/reset', requireLevel(ADMIN), wrap(async (req, res) => {
    // VICIdial "reset lead-called-status": make every non-final lead dialable again.
    const finals = (await knex('statuses').where('completed', 'Y').select('id')).map(s => s.id);
    const n = await knex('leads').where('list_id', req.params.id).whereNotIn('status', finals.concat(['INCALL'])).update({ status: 'NEW', modify_date: new Date() });
    await audit(actor(req), 'lists', 'RESET', req.params.id, String(n));
    res.json({ reset: n });
  }));

  // ---- recordings --------------------------------------------------------------
  r.get('/recordings', requireLevel(MANAGER), wrap(async (req, res) => {
    const q = knex('recordings').orderBy('start_time', 'desc').limit(200);
    if (req.query.lead) q.where('lead_id', idParam(req.query.lead));
    if (req.query.user) q.where('user', String(req.query.user));
    const rows = await q;
    res.json({ rows: rows.map(x => ({ id: String(x.recording_id), lead: x.lead_id ? String(x.lead_id) : '', user: x.user, date: formatStamp(x.start_time, config.timezone), length: Number(x.length_in_sec || 0), filename: x.filename })) });
  }));
  r.get('/recordings/:id/audio', requireLevel(MANAGER), wrap(async (req, res) => {
    const rec = await knex('recordings').where('recording_id', idParam(req.params.id)).first();
    if (!rec) throw httpError(404, 'Recording not found.');
    const dir = path.resolve(config.telephony.recordingDir);
    const file = path.resolve(dir, path.basename(rec.filename) + '.wav');
    if (!file.startsWith(dir + path.sep) || !fs.existsSync(file)) throw httpError(404, 'Audio file is not on this server.');
    await audit(actor(req), 'recordings', 'LISTEN', String(rec.recording_id), '');
    res.type('audio/wav').sendFile(file);
  }));

  // ---- reports / real time -------------------------------------------------------------
  r.get('/reports/run', requireLevel(MANAGER), wrap(async (req, res) => {
    const name = String(req.query.name || '');
    if (!groups.reportAllowed(req.group, name)) throw httpError(403, 'Your user group is not allowed to run the report "' + name + '".');
    res.json(await reports.run(name, req.query));
  }));
  r.get('/realtime', requireLevel(MANAGER), wrap(async (req, res) => {
    const live = await reports.live();
    const viewGroups = groups.adminGroupFilter(req.group);
    if (viewGroups) {
      const allowed = new Set((await knex('users').whereIn('user_group', viewGroups).select('user')).map(u => u.user));
      live.agents = live.agents.filter(a => allowed.has(a.user));
    }
    res.json(live);
  }));
  r.get('/servers', requireLevel(MANAGER), wrap(async (req, res) => res.json({ rows: await serverRows(knex), telephony: engine.driver.status() })));
  r.get('/admin-log', requireLevel(ADMIN), wrap(async (req, res) => {
    const rows = await knex('admin_log').orderBy('id', 'desc').limit(Math.min(Number(req.query.limit) || 200, 1000));
    res.json({ rows: rows.map(x => ({ ...x, event_time: formatStamp(x.event_time, config.timezone) })) });
  }));
  r.get('/events', requireLevel(MANAGER), (req, res) => bus.sse(req, res, ['admin', 'chat']));
  r.post('/realtime/agents/:user/logout', requireLevel(ADMIN), wrap(async (req, res) => {
    const a = await knex('live_agents').where('user', req.params.user).first();
    if (!a) throw httpError(404, 'Agent is not logged in.');
    if (a.status === 'INCALL') throw httpError(409, 'Agent is on a call.');
    await engine.serial('agent:' + a.user, () => engine.logoutInternal(a, 'FORCED'));
    await audit(actor(req), 'realtime', 'LOGOUT', a.user, '');
    res.json({ ok: true });
  }));

  // ---- chat --------------------------------------------------------------------
  r.get('/chat', requireLevel(MANAGER), wrap(async (req, res) => {
    const rows = await knex('chat_messages').where('room', 'admin').orderBy('id', 'desc').limit(50);
    res.json({ rows: rows.reverse().map(x => ({ id: String(x.id), user: x.user, message: x.message, at: toDate(x.created_at).toISOString() })) });
  }));
  r.post('/chat', requireLevel(MANAGER), wrap(async (req, res) => {
    const message = String(req.body?.message || '').trim().slice(0, 1000);
    if (!message) throw httpError(400, 'Type a message.');
    const now = new Date();
    await knex('chat_messages').insert({ user: req.user.user, room: 'admin', message, created_at: now });
    bus.publish('chat', { type: 'chat', user: req.user.user, message, at: now.toISOString() });
    res.status(201).json({ ok: true });
  }));

  // ---- AGENT console ---------------------------------------------------------------
  const agentGroup = async (req) => (await groups.groupOf(knex, req.user.user)).group || {};
  const yes = v => v === 'Y';
  async function chatGroupsFor(group) {
    const all = (await knex('user_groups').select('id', 'name').orderBy('id'));
    const list = groups.words(group.agent_allowed_chat_groups ?? '---ALL---');
    if (list.some(x => ['---ALL---', 'ALL-GROUPS'].includes(x))) return all;
    return all.filter(g => list.includes(g.id));
  }

  r.get('/agent/options', requireLevel(AGENT), wrap(async (req, res) => {
    const u = await knex('users').where('user', req.user.user).first();
    const group = await agentGroup(req);
    let campaigns = await knex('campaigns').where('active', 'Y').select('campaign_id', 'campaign_name', 'dial_method', 'closer_campaigns', 'xfer_groups');
    campaigns = campaigns.filter(c => groups.listAllows(group.allowed_campaigns || '---ALL---', c.campaign_id));
    const ingroups = await knex('inbound_groups').where('active', 'Y').select('group_id', 'group_name', 'group_color');
    const pauseCodes = await knex('pause_codes').select('id', 'name');
    const presets = await knex('campaign_presets').select('id', 'campaign_id', 'preset_number', 'preset_hide_number').orderBy('id');
    const x = flag => groups.xferAllowed(group, flag);
    res.json({
      user: req.user,
      campaigns: campaigns.map(c => ({
        id: c.campaign_id, name: c.campaign_name, dialMethod: c.dial_method, closers: String(c.closer_campaigns || '').split(/\s+/).filter(Boolean), xferGroups: String(c.xfer_groups || '').split(/\s+/).filter(Boolean),
        presets: presets.filter(p => p.campaign_id === c.campaign_id || p.campaign_id === '---ALL---').map(p => ({ id: p.id, number: p.preset_hide_number === 'Y' ? '' : p.preset_number }))
      })),
      ingroups: ingroups.map(g => ({ id: g.group_id, name: g.group_name, color: g.group_color })),
      pauseCodes,
      phone: u.phone_login || '',
      group: {
        id: group.id || '', fullscreen: yes(group.agent_fullscreen), statusView: groups.words(group.agent_status_viewable_groups ?? '---ALL---').length > 0,
        statusViewTime: yes(group.agent_status_view_time), callLogView: yes(group.agent_call_log_view),
        chatGroups: (await chatGroupsFor(group)).map(g => ({ id: g.id, name: g.name })),
        xfer: {
          consultative: x('agent_xfer_consultative'), dialOverride: x('agent_xfer_dial_override'), voicemail: x('agent_xfer_vm_transfer'), blind: x('agent_xfer_blind_transfer'),
          dialWithCustomer: x('agent_xfer_dial_with_customer'), parkCustomerDial: x('agent_xfer_park_customer_dial'), park3way: x('agent_xfer_park_3way')
        }
      },
      sip: {
        wss: group.webphone_url_override || process.env.SIP_WSS || '', domain: process.env.SIP_DOMAIN || '', iceServers: iceServers(),
        dialpad: group.webphone_dialpad_override && group.webphone_dialpad_override !== 'DISABLED' ? group.webphone_dialpad_override : '',
        autoAnswer: group.webphone_auto_answer_override && group.webphone_auto_answer_override !== 'DISABLED' ? group.webphone_auto_answer_override : ''
      }
    });
  }));

  // Agent Status View: which agents this agent may see (VICIdial "Agent Status Viewable Groups").
  r.get('/agent/team', requireLevel(AGENT), wrap(async (req, res) => {
    const group = await agentGroup(req);
    const list = groups.words(group.agent_status_viewable_groups ?? '---ALL---');
    if (!list.length) throw httpError(403, 'Agent status view is turned off for your user group.');
    const me = await knex('live_agents').where('user', req.user.user).first();
    const everyone = list.some(x => ['---ALL---', 'ALL-GROUPS'].includes(x));
    const groupIds = list.filter(x => !['---ALL---', 'ALL-GROUPS', 'CAMPAIGN-AGENTS', 'NOT-LOGGED-IN-AGENTS'].includes(x));
    const users = await knex('users').where('active', 'Y').select('user', 'full_name', 'user_group');
    const byUser = new Map(users.map(u => [u.user, u]));
    const live = await knex('live_agents').select('user', 'campaign_id', 'status', 'pause_code', 'last_state_change');
    const visible = a => everyone || groupIds.includes(byUser.get(a.user)?.user_group) || (list.includes('CAMPAIGN-AGENTS') && me && a.campaign_id === me.campaign_id);
    const now = Date.now();
    const rows = live.filter(visible).map(a => ({
      user: a.user, name: byUser.get(a.user)?.full_name || '', group: byUser.get(a.user)?.user_group || '', campaign: a.campaign_id, status: a.status, pauseCode: a.pause_code || '',
      seconds: yes(group.agent_status_view_time) ? Math.max(0, Math.round((now - toDate(a.last_state_change).getTime()) / 1000)) : null
    }));
    if (list.includes('NOT-LOGGED-IN-AGENTS')) {
      const on = new Set(live.map(a => a.user));
      for (const u of users) if (!on.has(u.user) && (everyone || groupIds.includes(u.user_group))) rows.push({ user: u.user, name: u.full_name || '', group: u.user_group, campaign: '', status: 'LOGGED OUT', pauseCode: '', seconds: null });
    }
    res.json({ rows: rows.sort((a, b) => a.user.localeCompare(b.user)), showTime: yes(group.agent_status_view_time) });
  }));

  // Agent Call Log View: the agent's own calls today.
  r.get('/agent/call-log', requireLevel(AGENT), wrap(async (req, res) => {
    const group = await agentGroup(req);
    if (!yes(group.agent_call_log_view)) throw httpError(403, 'Call log view is turned off for your user group.');
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    const rows = await knex('call_log').where('user', req.user.user).where('call_date', '>=', since).orderBy('call_date', 'desc').limit(200);
    res.json({ rows: rows.map(c => ({ when: formatStamp(c.call_date, config.timezone), direction: c.direction, phone: c.phone_number, campaign: c.campaign_id, ingroup: c.ingroup_id || '', status: c.status, seconds: Number(c.length_in_sec || 0), lead: c.lead_id ? String(c.lead_id) : '' })) });
  }));

  // Agent chat, limited to "Agent Allowed Chat Groups". Room per user group.
  const chatRoom = async (req, id) => {
    const allowed = await chatGroupsFor(await agentGroup(req));
    if (!allowed.some(g => g.id === id)) throw httpError(403, 'You cannot chat with that user group.');
    return 'group:' + id;
  };
  r.get('/agent/chat', requireLevel(AGENT), wrap(async (req, res) => {
    const room = await chatRoom(req, String(req.query.group || ''));
    const rows = await knex('chat_messages').where('room', room).orderBy('id', 'desc').limit(50);
    res.json({ rows: rows.reverse().map(x => ({ id: String(x.id), user: x.user, message: x.message, at: toDate(x.created_at).toISOString() })) });
  }));
  r.post('/agent/chat', requireLevel(AGENT), wrap(async (req, res) => {
    const room = await chatRoom(req, String(req.body?.group || ''));
    const message = String(req.body?.message || '').trim().slice(0, 1000);
    if (!message) throw httpError(400, 'Type a message.');
    await knex('chat_messages').insert({ user: req.user.user, room, message, created_at: new Date() });
    res.status(201).json({ ok: true });
  }));

  r.get('/agent/state', requireLevel(AGENT), wrap(async (req, res) => {
    await engine.heartbeat(req.user.user);
    const snap = await engine.snapshot(req.user.user);
    if (snap.loggedIn) snap.statuses = await engine.availableStatuses(snap.agent.campaign);
    res.json(snap);
  }));
  r.get('/agent/events', requireLevel(AGENT), (req, res) => bus.sse(req, res, ['agent:' + req.user.user]));

  const agentAction = (fn) => wrap(async (req, res) => {
    const out = await fn(req);
    if (out && out.loggedIn && !out.statuses) out.statuses = await engine.availableStatuses(out.agent.campaign);
    res.json(out || { ok: true });
  });
  r.post('/agent/login', requireLevel(AGENT), agentAction(req => engine.login(req.user.user, { campaignId: String(req.body?.campaign || ''), phone: req.body?.phone, closers: req.body?.closers || [], ip: ip(req) })));
  r.post('/agent/logout', requireLevel(AGENT), agentAction(req => engine.logout(req.user.user)));
  r.post('/agent/ready', requireLevel(AGENT), agentAction(req => engine.ready(req.user.user)));
  r.post('/agent/pause', requireLevel(AGENT), agentAction(req => engine.pause(req.user.user, req.body?.code || '')));
  r.post('/agent/reconnect-phone', requireLevel(AGENT), agentAction(req => engine.reconnectPhone(req.user.user)));
  r.post('/agent/manual-dial', requireLevel(AGENT), agentAction(req => engine.manualDial(req.user.user, { phone: req.body?.phone, leadId: req.body?.leadId ? idParam(req.body.leadId) : null, phoneCode: req.body?.phoneCode })));
  r.post('/agent/dial-next', requireLevel(AGENT), agentAction(req => engine.dialNext(req.user.user)));
  r.post('/agent/hangup', requireLevel(AGENT), agentAction(req => engine.hangup(req.user.user)));
  r.post('/agent/dispo', requireLevel(AGENT), agentAction(req => engine.dispo(req.user.user, {
    status: req.body?.status, callbackAt: req.body?.callbackAt, callbackUserOnly: Boolean(req.body?.callbackUserOnly), comments: req.body?.comments || '', pauseAfter: Boolean(req.body?.pauseAfter)
  })));
  r.post('/agent/transfer', requireLevel(AGENT), agentAction(req => engine.transfer(req.user.user, String(req.body?.ingroup || ''))));
  const target = req => ({ preset: req.body?.preset ? String(req.body.preset).slice(0, 40) : '', number: String(req.body?.number || '').slice(0, 30) });
  r.post('/agent/xfer/blind', requireLevel(AGENT), agentAction(req => engine.blindTransferNumber(req.user.user, target(req))));
  r.post('/agent/xfer/voicemail', requireLevel(AGENT), agentAction(req => engine.leaveVoicemail(req.user.user)));
  r.post('/agent/xfer/dial', requireLevel(AGENT), agentAction(req => engine.dialThird(req.user.user, target(req), { park: Boolean(req.body?.park) })));
  r.post('/agent/xfer/hangup-third', requireLevel(AGENT), agentAction(req => engine.hangupThirdParty(req.user.user)));
  r.post('/agent/xfer/park', requireLevel(AGENT), agentAction(req => engine.parkCustomer(req.user.user)));
  r.post('/agent/xfer/grab', requireLevel(AGENT), agentAction(req => engine.grabCustomer(req.user.user)));
  r.post('/agent/xfer/leave', requireLevel(AGENT), agentAction(req => engine.leaveThreeWay(req.user.user)));
  r.post('/agent/record', requireLevel(AGENT), agentAction(req => engine.record(req.user.user, Boolean(req.body?.on))));
  r.post('/agent/dtmf', requireLevel(AGENT), agentAction(req => engine.dtmf(req.user.user, String(req.body?.digits || '').slice(0, 20))));
  r.put('/agent/lead/:id', requireLevel(AGENT), agentAction(req => engine.updateLead(req.user.user, idParam(req.params.id), req.body || {})));
  r.get('/agent/callbacks', requireLevel(AGENT), wrap(async (req, res) => {
    const rows = await knex('callbacks').leftJoin('leads', 'leads.lead_id', 'callbacks.lead_id').where('callbacks.user', req.user.user).where('callbacks.recipient', 'USERONLY')
      .where('callbacks.status', 'ACTIVE').select('callbacks.*', 'leads.phone_number', 'leads.first_name', 'leads.last_name').orderBy('callbacks.callback_time').limit(200);
    const now = new Date();
    res.json({ rows: rows.map(c => ({ id: String(c.callback_id), lead: String(c.lead_id), phone: c.phone_number, name: [c.first_name, c.last_name].filter(Boolean).join(' '), when: formatStamp(c.callback_time, config.timezone), due: toDate(c.callback_time) <= now, comments: c.comments })) });
  }));
  r.get('/agent/timeclock', requireLevel(AGENT), wrap(async (req, res) => {
    const open = await knex('timeclock').where({ user: req.user.user }).whereNull('punch_out').first();
    res.json({ clockedIn: Boolean(open), since: open ? toDate(open.punch_in).toISOString() : null });
  }));

  return r;

  function actor(req) { return { user: req.user.user, level: req.user.level, ip: ip(req) }; }
}

// SIP_ICE_SERVERS: JSON array of RTCIceServer objects, e.g.
// [{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:turn.example.com:3478","username":"u","credential":"p"}]
function iceServers() {
  try {
    const v = JSON.parse(process.env.SIP_ICE_SERVERS || '[]');
    return Array.isArray(v) ? v.filter(x => x && (typeof x.urls === 'string' || Array.isArray(x.urls))) : [];
  } catch { return []; }
}

function idParam(v) {
  const s = String(v ?? '');
  if (!/^\d{1,18}$/.test(s)) throw httpError(400, 'Invalid id.');
  return s;
}

async function serverRows(knex) {
  const rows = await knex('servers').select('*').orderBy('id');
  return rows.map(s => ({
    id: s.id, description: s.name, ip: s.ip || '', act: s.active === 'Y' ? (s.ami_state === 'UP' ? 'Y/Y/Y' : 'Y/N/N') : 'N/N/N', load: Number(s.load || 0), cpu: s.cpu || '0%',
    chan: Number(s.channels || 0), agent: Number(s.agents || 0), disk: s.disk || '', outbound: s.ami_state === 'UP' ? 'LINK' : 'DOWN', inbound: s.ami_state === 'UP' ? 'LINK' : 'DOWN',
    heartbeat: s.heartbeat_at ? toDate(s.heartbeat_at).toISOString() : ''
  }));
}

module.exports = { buildApi, serverRows };
