'use strict';
// The dialer engine: agent sessions, outbound auto-dialing (Ratio / Adaptive /
// Manual), inbound queues (DIDs, in-groups, call menus), call routing,
// dispositions, callbacks, recordings and agent time logging.
//
// It plays the role of VICIdial's AST_VDauto_dial, AST_VDhopper,
// AST_manager_listen, agi-VDAD_ALL_inbound and vdc_db_query.php together, in one
// process, against the same database the admin screens use.

const os = require('node:os');
const fs = require('node:fs');
const crypto = require('node:crypto');
const groups = require('../auth/groups');
const { EventEmitter } = require('node:events');
const { Hopper } = require('./hopper');
const { toDate, secondsBetween, dayKey, digits, httpError, hhmmToMinutes, inWindow, localMinutes, formatStamp } = require('../lib/util');

const AUTO_METHODS = new Set(['RATIO', 'ADAPT_HARD_LIMIT', 'ADAPT_AVG', 'ADAPT_TAPERED']);
const PENDING = ['SENT', 'RINGING', 'LIVE'];

class DialerEngine extends EventEmitter {
  constructor({ knex, driver, bus, config, logger = console }) {
    super();
    this.knex = knex;
    this.driver = driver;
    this.bus = bus;
    this.cfg = config;
    this.tz = config.timezone || 'UTC';
    this.log = logger;
    this.hopper = new Hopper(knex, { timezone: this.tz, logger });
    this.locks = new Map();
    this.menus = new Map(); // callId -> menu_id while in an IVR
    this.xferDtmf = new Map(); // xferId -> preset DTMF to send once the third party answers
    this.timer = null;
    this.ticking = false;
    this.lastHopper = 0;
    this.lastAdapt = 0;
    this.lastStats = 0;
    this.lastRemote = 0;
  }

  // ---------------------------------------------------------------------
  // lifecycle
  // ---------------------------------------------------------------------
  async start({ timers = true } = {}) {
    const d = this.driver;
    const on = (evt, key, fn) => d.on(evt, e => this.serial(key(e), () => fn.call(this, e)).catch(err => this.log.error?.(`[engine] ${evt}: ${err.message}`)));
    on('customer:ringing', e => e.callId, this.onRinging);
    on('customer:answered', e => e.callId, this.onAnswered);
    on('customer:failed', e => e.callId, this.onFailed);
    on('customer:hangup', e => e.callId, this.onHangup);
    on('inbound:new', e => e.callId, this.onInbound);
    on('menu:digit', e => e.callId, this.onMenuDigit);
    on('agent:answered', e => 'agent:' + e.user, this.onAgentAnswered);
    on('agent:hangup', e => 'agent:' + e.user, this.onAgentHangup);
    on('xfer:answered', e => 'xfer:' + e.xferId, this.onXferAnswered);
    on('xfer:hangup', e => 'xfer:' + e.xferId, this.onXferHangup);
    await this.recover();
    d.start();
    if (timers) {
      this.timer = setInterval(() => this.tick().catch(err => this.log.error?.('[engine] tick failed', err)), this.cfg.dialer.tickMs);
      this.timer.unref?.();
    }
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.driver.stop();
  }

  // Calls in flight cannot survive a restart (the PBX state is unknown), so
  // close them and put logged-in agents back into PAUSED.
  async recover() {
    const k = this.knex;
    const now = new Date();
    const calls = await k('auto_calls').select('*');
    for (const c of calls) {
      await k('call_log').where('call_id', c.log_id || c.call_id).update({ end_time: now, term_reason: 'RESTART' });
      if (c.lead_id && !c.user) await k('leads').where({ lead_id: c.lead_id, status: 'INCALL' }).update({ status: 'ERI' });
    }
    await k('auto_calls').delete();
    await k('hopper').where('status', '<>', 'READY').delete();
    await k('callbacks').where('status', 'LIVE').update({ status: 'ACTIVE' });
    const agents = await k('live_agents').where('remote', 'N');
    for (const a of agents) {
      await k('live_agents').where('user', a.user).update({ status: a.status === 'DISPO' || a.status === 'INCALL' ? 'DISPO' : 'PAUSED', pause_code: a.status === 'INCALL' || a.status === 'DISPO' ? a.pause_code : 'RESTRT', phone_state: 'IDLE', phone_channel: '', call_id: '', last_state_change: now, last_update: now });
    }
  }

  // Serialise work per call / per agent so AMI events and agent clicks for the
  // same entity never interleave.
  serial(key, fn) {
    const prev = this.locks.get(key) || Promise.resolve();
    // prev never rejects: only the settled "tail" promise is stored.
    const next = prev.then(fn);
    const tail = next.catch(() => {});
    this.locks.set(key, tail);
    tail.then(() => { if (this.locks.get(key) === tail) this.locks.delete(key); });
    return next;
  }

  safe(key, fn) {
    return this.serial(key, fn).catch(err => this.log.error?.(`[engine] ${key}: ${err.message}`));
  }

  // ---------------------------------------------------------------------
  // small helpers
  // ---------------------------------------------------------------------
  async insertId(table, row, col) {
    if (this.knex.dialect === 'mssql') {
      const res = await this.knex(table).insert(row, [col]);
      return res[0][col];
    }
    const res = await this.knex(table).insert(row);
    return res[0];
  }

  async campaign(id) { return id ? this.knex('campaigns').where('campaign_id', id).first() : null; }
  async ingroup(id) { return id ? this.knex('inbound_groups').where('group_id', id).first() : null; }
  async agentRow(user) { return this.knex('live_agents').where('user', user).first(); }

  async setting(id, fallback = '') {
    const row = await this.knex('system_settings').where('id', id).first();
    return row ? row.value : fallback;
  }

  async bumpStats(campaignId, field) {
    if (!campaignId) return;
    const k = this.knex;
    const day = dayKey(new Date(), this.tz);
    const n = await k('dial_stats').where({ campaign_id: campaignId, day }).increment(field, 1);
    if (!n) {
      try { await k('dial_stats').insert({ campaign_id: campaignId, day, calls: 0, answers: 0, drops: 0, [field]: 1 }); }
      catch { await k('dial_stats').where({ campaign_id: campaignId, day }).increment(field, 1); }
    }
  }

  newCallId() {
    // 32 hex chars: valid as an Asterisk ChannelId and as a database key.
    return crypto.randomUUID().replace(/-/g, '');
  }

  publishAdmin(payload) { this.bus?.publish('admin', { type: 'live', ...payload }); }
  async pushAgent(user) {
    if (!this.bus) return;
    try { this.bus.publish('agent:' + user, { type: 'state', state: await this.snapshot(user) }); } catch { /* agent gone */ }
  }

  async callTimeOpen(callTimeId, now = new Date()) {
    if (!callTimeId) return true;
    const ct = await this.knex('call_times').where('id', callTimeId).first();
    if (!ct || ct.active === 'N') return true;
    return inWindow(localMinutes(now, this.tz), hhmmToMinutes(ct.start), hhmmToMinutes(ct.end));
  }

  // ---------------------------------------------------------------------
  // agent time log (vicidial_agent_log semantics: pause -> wait -> talk -> dispo)
  // ---------------------------------------------------------------------
  async openLog(agent, { paused, subStatus = '' }, now = new Date()) {
    const user = await this.knex('users').where('user', agent.user).first();
    return this.insertId('agent_log', {
      user: agent.user, campaign_id: agent.campaign_id, user_group: user ? user.user_group : '', event_time: now,
      pause_epoch: paused ? now : null, wait_epoch: paused ? null : now, sub_status: subStatus, status: ''
    }, 'agent_log_id');
  }

  // Close the segment the agent is in and return the agent_log id.
  async closeSegment(agent, now = new Date()) {
    const k = this.knex;
    const row = agent.agent_log_id ? await k('agent_log').where('agent_log_id', agent.agent_log_id).first() : null;
    if (!row) return null;
    const upd = {};
    if (agent.status === 'PAUSED' && row.pause_epoch) upd.pause_sec = Number(row.pause_sec || 0) + secondsBetween(row.pause_epoch, now);
    if ((agent.status === 'READY' || agent.status === 'QUEUE' || agent.status === 'CLOSER') && row.wait_epoch) upd.wait_sec = Number(row.wait_sec || 0) + secondsBetween(row.wait_epoch, now);
    if (agent.status === 'INCALL' && row.talk_epoch) upd.talk_sec = secondsBetween(row.talk_epoch, now);
    if (agent.status === 'DISPO' && row.dispo_epoch) upd.dispo_sec = secondsBetween(row.dispo_epoch, now);
    if (Object.keys(upd).length) await k('agent_log').where('agent_log_id', row.agent_log_id).update(upd);
    return row.agent_log_id;
  }

  // ---------------------------------------------------------------------
  // AGENT API
  // ---------------------------------------------------------------------
  async login(user, { campaignId, phone, closers = [], ip = '' }) {
    return this.serial('agent:' + user, async () => {
      const k = this.knex;
      const now = new Date();
      const u = await k('users').where({ user, active: 'Y' }).first();
      if (!u) throw httpError(403, 'User is not active.');
      const campaign = await this.campaign(campaignId);
      if (!campaign || campaign.active !== 'Y') throw httpError(400, 'Choose an active campaign.');
      const group = await k('user_groups').where('id', u.user_group).first();
      if (group && !groups.listAllows(group.allowed_campaigns || '---ALL---', campaignId)) {
        throw httpError(403, 'Your user group is not allowed into this campaign.');
      }
      if (group && !(await groups.ipAllowed(k, group.agent_ip_list, ip))) {
        throw httpError(403, 'Agent login is not allowed from your network (' + (ip || 'unknown IP') + ').');
      }
      if (groups.timeclockRequired(group, u)) {
        const open = await k('timeclock').where({ user }).whereNull('punch_out').first();
        if (!open) throw httpError(403, 'Clock in on the Timeclock before logging in.');
      }
      if (groups.shiftRule(group, u) !== 'OFF' && !(await groups.shiftOpen(k, group, now, this.tz))) {
        throw httpError(403, 'You are outside your scheduled shift.');
      }
      const phoneId = String(phone || u.phone_login || '').trim();
      const ph = await k('phones').where('id', phoneId).first();
      if (!ph || ph.status !== 'ACTIVE') throw httpError(400, 'Phone login ' + (phoneId || '(blank)') + ' is not an active phone.');
      const inUse = await k('live_agents').where('phone', phoneId).whereNot('user', user).first();
      if (inUse) throw httpError(409, 'Phone ' + phoneId + ' is already in use by agent ' + inUse.user + '.');

      const existing = await this.agentRow(user);
      if (existing) {
        if (existing.status === 'INCALL') throw httpError(409, 'You are on a call; finish it before logging in again.');
        await this.logoutInternal(existing, 'RELOGIN');
      }
      const allowedClosers = String(campaign.closer_campaigns || '').split(/\s+/).filter(Boolean);
      const chosen = (Array.isArray(closers) ? closers : String(closers).split(/[\s,]+/)).filter(g => g && (!allowedClosers.length || allowedClosers.includes(g)));
      const conf = await this.allocateConference();
      const row = {
        user, campaign_id: campaignId, status: 'PAUSED', pause_code: 'LOGIN', conf_exten: conf, phone: phoneId, phone_state: 'IDLE',
        closer_campaigns: chosen.length ? ' ' + chosen.join(' ') + ' ' : '', call_id: '', log_id: '', lead_id: null, ingroup_id: '', calls_today: 0,
        remote: 'N', login_time: now, last_state_change: now, last_update: now
      };
      await k('live_agents').insert(row);
      const logId = await this.openLog(row, { paused: true, subStatus: 'LOGIN' }, now);
      await k('live_agents').where('user', user).update({ agent_log_id: logId });
      await k('user_log').insert({ user, event: 'LOGIN', campaign_id: campaignId, user_group: u.user_group, event_time: now, ip });
      await k('users').where('user', user).update({ phone_login: phoneId });
      await this.callAgentPhone(user);
      this.publishAdmin({ event: 'agent-login', user });
      return this.snapshot(user);
    });
  }

  async allocateConference() {
    const k = this.knex;
    const used = new Set((await k('live_agents').select('conf_exten')).map(r => r.conf_exten));
    const confs = await k('conferences').select('id').orderBy('id');
    for (const c of confs) if (!used.has(c.id)) return c.id;
    for (let n = 8600051; n < 8609999; n++) if (!used.has(String(n))) return String(n);
    throw httpError(503, 'No free conference rooms.');
  }

  phoneDialString(ph) {
    if (ph.dial_string) return ph.dial_string;
    const proto = ph.protocol === 'EXTERNAL' ? 'Local' : (ph.protocol || 'PJSIP');
    return proto === 'Local' ? `Local/${ph.id}@wave-external` : `${proto}/${ph.id}`;
  }

  // Ring the agent's phone and join it to their conference ("agent session").
  async callAgentPhone(user) {
    const k = this.knex;
    const a = await this.agentRow(user);
    if (!a) throw httpError(404, 'Not logged in.');
    const ph = await k('phones').where('id', a.phone).first();
    if (!ph) throw httpError(400, 'Phone not found.');
    await k('live_agents').where('user', user).update({ phone_state: 'RINGING' });
    try {
      await this.driver.originateAgent({ user, dialString: this.phoneDialString(ph), conf: a.conf_exten });
    } catch (err) {
      await k('live_agents').where('user', user).update({ phone_state: 'IDLE' });
      this.log.warn?.(`[engine] agent ${user} phone originate failed: ${err.message}`);
    }
    await this.pushAgent(user);
  }

  async onAgentAnswered({ user, channel }) {
    const n = await this.knex('live_agents').where('user', user).update({ phone_state: 'UP', phone_channel: channel || '' });
    if (n) { await this.pushAgent(user); this.publishAdmin({ event: 'agent-phone', user, state: 'UP' }); }
  }

  async onAgentHangup({ user }) {
    const k = this.knex;
    const a = await this.agentRow(user);
    if (!a || a.remote === 'Y') return; // remote agents get a fresh leg per call
    await this.dropThird(a);
    await k('live_agents').where('user', user).update({ phone_state: 'IDLE', phone_channel: '' });
    if (a.status === 'READY' || a.status === 'QUEUE' || a.status === 'CLOSER') {
      await this.transitionPause(await this.agentRow(user), 'PHONE');
    }
    await this.pushAgent(user);
    this.publishAdmin({ event: 'agent-phone', user, state: 'IDLE' });
  }

  async ready(user) {
    return this.serial('agent:' + user, async () => {
      const a = await this.agentRow(user);
      if (!a) throw httpError(404, 'You are not logged in to a campaign.');
      if (a.status === 'READY' || a.status === 'CLOSER') return this.snapshot(user);
      if (a.status !== 'PAUSED') throw httpError(409, 'Finish the current call first.');
      if (a.remote !== 'Y' && a.phone_state !== 'UP') throw httpError(409, 'Your phone is not connected. Use "Reconnect phone" first.');
      const now = new Date();
      await this.closeSegment(a, now);
      await this.knex('agent_log').where('agent_log_id', a.agent_log_id).update({ wait_epoch: now });
      await this.knex('live_agents').where('user', user).update({ status: 'READY', pause_code: '', last_state_change: now });
      this.publishAdmin({ event: 'agent-status', user, status: 'READY' });
      await this.pushAgent(user);
      return this.snapshot(user);
    });
  }

  async pause(user, code = '') {
    return this.serial('agent:' + user, async () => {
      const a = await this.agentRow(user);
      if (!a) throw httpError(404, 'You are not logged in to a campaign.');
      code = String(code || '').toUpperCase().slice(0, 10);
      if (code) {
        const pc = await this.knex('pause_codes').where('id', code).first();
        if (!pc) throw httpError(400, 'Unknown pause code ' + code + '.');
      }
      if (a.status === 'PAUSED') {
        await this.knex('live_agents').where('user', user).update({ pause_code: code });
        await this.knex('agent_log').where('agent_log_id', a.agent_log_id).update({ sub_status: code });
      } else if (a.status === 'READY' || a.status === 'CLOSER') {
        await this.transitionPause(a, code);
      } else {
        throw httpError(409, 'You can pause after the call is dispositioned.');
      }
      await this.pushAgent(user);
      return this.snapshot(user);
    });
  }

  // READY -> PAUSED: close the waiting segment and start a new pause cycle.
  async transitionPause(a, code) {
    const now = new Date();
    await this.closeSegment(a, now);
    const logId = await this.openLog(a, { paused: true, subStatus: code }, now);
    await this.knex('live_agents').where('user', a.user).update({ status: 'PAUSED', pause_code: code, agent_log_id: logId, last_state_change: now });
    this.publishAdmin({ event: 'agent-status', user: a.user, status: 'PAUSED', code });
    await this.cancelOrphanCalls(a.campaign_id);
  }

  // When the last active agent of a campaign pauses or logs out, outbound calls that are
  // still ringing have nobody to go to. Hanging them up now ends them as no-answer (NA)
  // instead of letting the customer pick up to silence, which would count as a drop.
  async cancelOrphanCalls(campaignId) {
    if (!campaignId) return;
    const k = this.knex;
    const active = await k('live_agents').where('campaign_id', campaignId).whereNot('status', 'PAUSED').count({ n: '*' }).first();
    if (Number(active?.n || 0) > 0) return;
    const ringing = await k('auto_calls').where({ campaign_id: campaignId, direction: 'OUT' }).whereNot('manual', 'Y').whereIn('status', ['SENT', 'RINGING']);
    for (const c of ringing) {
      // Record the result first: whatever the driver reports for a cancelled call
      // (Asterisk sends a generic originate failure) then finds no call and is ignored.
      await this.safe(c.call_id, () => this.onFailed({ callId: c.call_id, reason: 'NA' }));
      try { await this.driver.hangup(c.call_id); } catch (err) { this.log.warn?.(`[engine] cancel ${c.call_id}: ${err.message}`); }
    }
    if (ringing.length) this.log.info?.(`[engine] ${campaignId}: no agents left, cancelled ${ringing.length} ringing call(s)`);
  }

  async logout(user, reason = 'LOGOUT') {
    return this.serial('agent:' + user, async () => {
      const a = await this.agentRow(user);
      if (!a) return { ok: true };
      if (a.status === 'INCALL') throw httpError(409, 'Hang up and disposition the call before logging out.');
      if (a.status === 'DISPO') throw httpError(409, 'Disposition the last call before logging out.');
      await this.logoutInternal(a, reason);
      return { ok: true };
    });
  }

  async logoutInternal(a, reason) {
    const k = this.knex;
    const now = new Date();
    await this.dropThird(a);
    await this.closeSegment(a, now);
    if (a.agent_log_id) await k('agent_log').where('agent_log_id', a.agent_log_id).update({ sub_status: reason === 'LOGOUT' ? (a.pause_code || 'LOGOUT') : reason });
    // The agent left (browser closed, timeout, forced logout) before dispositioning:
    // release the lead with NODISP so it is not stuck as INCALL and can be redialed.
    if ((a.status === 'DISPO' || a.status === 'INCALL') && a.lead_id) {
      if (a.status === 'INCALL' && a.call_id) {
        const call = await k('auto_calls').where('call_id', a.call_id).first();
        if (call) { try { await this.driver.hangup(call.call_id); } catch { /* gone */ } await k('auto_calls').where('call_id', call.call_id).delete(); }
      }
      await k('leads').where({ lead_id: a.lead_id, status: 'INCALL' }).update({ status: 'NODISP', modify_date: now });
      if (a.log_id) {
        await k('call_log').where({ call_id: a.log_id, status: 'INCALL' }).update({ status: 'NODISP' });
        await k('call_log').where({ call_id: a.log_id }).whereNull('end_time').update({ end_time: now });
      }
      if (a.agent_log_id) await k('agent_log').where('agent_log_id', a.agent_log_id).update({ status: 'NODISP' });
    }
    await k('live_agents').where('user', a.user).delete();
    await k('hopper').where({ user: a.user }).delete();
    const u = await k('users').where('user', a.user).first();
    await k('user_log').insert({ user: a.user, event: 'LOGOUT', campaign_id: a.campaign_id, user_group: u ? u.user_group : '', event_time: now });
    if (a.remote !== 'Y') { try { await this.driver.hangupAgent(a.user); } catch { /* phone already gone */ } }
    await this.cancelOrphanCalls(a.campaign_id);
    this.publishAdmin({ event: 'agent-logout', user: a.user, reason });
    this.bus?.publish('agent:' + a.user, { type: 'logout', reason });
  }

  async heartbeat(user) {
    await this.knex('live_agents').where('user', user).update({ last_update: new Date() });
  }

  async reconnectPhone(user) {
    const a = await this.agentRow(user);
    if (!a) throw httpError(404, 'Not logged in.');
    if (a.phone_state === 'UP') return this.snapshot(user);
    await this.callAgentPhone(user);
    return this.snapshot(user);
  }

  // ---- manual dialing ----------------------------------------------------
  async manualDial(user, { phone, leadId, phoneCode = '' } = {}) {
    return this.serial('agent:' + user, async () => {
      const k = this.knex;
      const a = await this.agentRow(user);
      if (!a) throw httpError(404, 'You are not logged in to a campaign.');
      if (a.status !== 'PAUSED' && !(a.status === 'READY')) throw httpError(409, 'Pause before placing a manual call.');
      if (a.phone_state !== 'UP') throw httpError(409, 'Your phone is not connected.');
      const campaign = await this.campaign(a.campaign_id);
      let lead;
      if (leadId) {
        lead = await k('leads').where('lead_id', leadId).first();
        if (!lead) throw httpError(404, 'Lead not found.');
        // Agents may only dial leads of their own campaign (its lists or manual-dial list)
        // or a callback assigned to them; other campaigns' leads stay private.
        const inCampaign = lead.list_id === (campaign.manual_dial_list_id || '998')
          || await k('lists').where({ list_id: lead.list_id, campaign_id: a.campaign_id }).first()
          || await k('callbacks').where({ lead_id: lead.lead_id }).where(w => w.where('user', user).orWhere('campaign_id', a.campaign_id)).first();
        if (!inCampaign) throw httpError(403, 'This lead does not belong to your campaign.');
      } else {
        const number = digits(phone);
        if (number.length < 3 || number.length > 18) throw httpError(400, 'Enter a valid phone number.');
        lead = await k('leads').where('phone_number', number).whereIn('list_id', k('lists').select('list_id').where('campaign_id', a.campaign_id)).first()
          || await k('leads').where({ phone_number: number, list_id: campaign.manual_dial_list_id || '998' }).first();
        if (!lead) {
          const id = await this.insertId('leads', { list_id: campaign.manual_dial_list_id || '998', status: 'NEW', phone_number: number, phone_code: digits(phoneCode), entry_date: new Date(), modify_date: new Date(), user }, 'lead_id');
          lead = await k('leads').where('lead_id', id).first();
        }
      }
      if (await this.isDnc(lead.phone_number, a.campaign_id) && (await this.setting('allow_manual_dial_dnc', 'N')) !== 'Y') {
        throw httpError(403, 'This number is on the Do Not Call list.');
      }
      await this.dialLead({ campaign, lead, agent: a, manual: true });
      return this.snapshot(user);
    });
  }

  // "Dial next number" for MANUAL campaigns: take the next lead from the hopper.
  async dialNext(user) {
    const a = await this.agentRow(user);
    if (!a) throw httpError(404, 'You are not logged in to a campaign.');
    const campaign = await this.campaign(a.campaign_id);
    let h = await this.hopper.take(a.campaign_id);
    if (!h) { await this.hopper.fill(campaign); h = await this.hopper.take(a.campaign_id); }
    if (!h) throw httpError(404, 'No dialable leads in this campaign right now.');
    return this.manualDial(user, { leadId: h.lead_id });
  }

  async isDnc(phone, campaignId) {
    const row = await this.knex('dnc').where('phone_number', phone).where(q => q.where('campaign_id', '').orWhere('campaign_id', campaignId || '')).first();
    return Boolean(row);
  }

  async resolveCarrier(campaign) {
    const k = this.knex;
    if (campaign.carrier_id) {
      const c = await k('carriers').where({ id: campaign.carrier_id, active: 'Y' }).first();
      if (c) return c;
    }
    return k('carriers').where('active', 'Y').orderBy('id').first();
  }

  async resolveCallerId(campaign, phone) {
    const k = this.knex;
    const acc = await k('campaign_cids').where({ campaign_id: campaign.campaign_id, active: 'Y' }).whereNot('outbound_cid', '');
    const ac = acc.find(r => r.areacode && phone.startsWith(r.areacode)) || null;
    if (ac) return ac.outbound_cid;
    if (campaign.cid_group_id) {
      const g = await k('cid_groups').where('id', campaign.cid_group_id).first();
      const nums = String(g?.numbers || '').split(/[\s,]+/).filter(Boolean);
      if (nums.length) return nums[Math.floor(Math.random() * nums.length)];
    }
    return campaign.campaign_cid || '';
  }

  buildDialString(carrier, campaign, lead) {
    const number = `${carrier.dial_prefix || ''}${campaign.dial_prefix || ''}${lead.phone_code || ''}${lead.phone_number}`;
    const tpl = carrier.dial_string || `${carrier.protocol || 'PJSIP'}/{number}@${carrier.id}`;
    return tpl.replace('{number}', number);
  }

  async dialLead({ campaign, lead, agent = null, manual = false, source = 'S' }) {
    const k = this.knex;
    const now = new Date();
    const carrier = await this.resolveCarrier(campaign);
    if (!carrier) throw httpError(503, 'No active carrier is configured. Add one under Admin > Carriers.');
    const callId = this.newCallId();
    const callerId = await this.resolveCallerId(campaign, lead.phone_number);
    await k('auto_calls').insert({
      call_id: callId, log_id: callId, direction: 'OUT', campaign_id: campaign.campaign_id, lead_id: lead.lead_id, list_id: lead.list_id,
      phone_number: lead.phone_number, status: 'SENT', user: agent ? agent.user : '', manual: manual ? 'Y' : 'N', call_time: now, last_update: now
    });
    await k('call_log').insert({
      call_id: callId, channel_id: callId, direction: 'OUT', lead_id: lead.lead_id, list_id: lead.list_id, campaign_id: campaign.campaign_id,
      phone_number: lead.phone_number, user: agent ? agent.user : '', status: 'INCALL', manual: manual ? 'Y' : 'N', call_date: now
    });
    await k('leads').where('lead_id', lead.lead_id).update({ status: 'INCALL', called_count: Number(lead.called_count || 0) + 1, last_local_call_time: now, modify_date: now, user: agent ? agent.user : '' });
    await k('lists').where('list_id', lead.list_id).update({ list_lastcalldate: now });
    await this.bumpStats(campaign.campaign_id, 'calls');
    if (agent) {
      // Reserve the agent for this manual call.
      const before = await this.agentRow(agent.user);
      const logId = await this.closeSegment(before, now);
      await k('agent_log').where('agent_log_id', logId).update({ talk_epoch: now, lead_id: lead.lead_id, call_id: callId });
      await k('live_agents').where('user', agent.user).update({ status: 'INCALL', call_id: callId, log_id: callId, lead_id: lead.lead_id, ingroup_id: '', last_result: '', last_state_change: now, last_call_time: now, calls_today: Number(before.calls_today || 0) + 1 });
      await this.pushAgent(agent.user);
    }
    this.publishAdmin({ event: 'call-sent', callId, campaign: campaign.campaign_id });
    try {
      await this.driver.originateCustomer({
        callId, dialString: this.buildDialString(carrier, campaign, lead), callerId, timeoutSec: Number(campaign.dial_timeout) || 26,
        amd: campaign.amd === 'Y' && !manual, campaignId: campaign.campaign_id
      });
    } catch (err) {
      this.log.warn?.(`[engine] originate failed ${callId}: ${err.message}`);
      setImmediate(() => this.serial(callId, () => this.onFailed({ callId, reason: 'ERI' })).catch(() => {}));
    }
    return callId;
  }

  // ---- in-call actions -----------------------------------------------------
  async hangup(user) {
    return this.serial('agent:' + user, async () => {
      const a = await this.agentRow(user);
      if (!a) throw httpError(404, 'Not logged in.');
      if (a.status !== 'INCALL') return this.snapshot(user);
      await this.dropThird(a);
      const call = a.call_id ? await this.knex('auto_calls').where('call_id', a.call_id).first() : null;
      if (call) {
        try { await this.driver.hangup(call.call_id); } catch (err) { this.log.warn?.(`[engine] hangup ${call.call_id}: ${err.message}`); }
        await this.endAgentCall(call, 'AGENT');
      } else {
        await this.toDispo(a, new Date());
      }
      return this.snapshot(user);
    });
  }

  async toDispo(a, now) {
    const k = this.knex;
    if (a.status !== 'INCALL') return;
    await this.closeSegment(a, now);
    await k('agent_log').where('agent_log_id', a.agent_log_id).update({ dispo_epoch: now });
    await k('live_agents').where('user', a.user).update({ status: 'DISPO', last_state_change: now, last_call_finish: now });
    this.publishAdmin({ event: 'agent-status', user: a.user, status: 'DISPO' });
    await this.pushAgent(a.user);
  }

  async availableStatuses(campaignId) {
    const k = this.knex;
    const sys = await k('statuses').where('selectable', 'Y');
    const camp = await k('campaign_statuses').where('selectable', 'Y').whereIn('campaign_id', [campaignId, '---ALL---']);
    const map = new Map();
    for (const s of sys) map.set(s.id, { id: s.id, name: s.name, callback: s.callback, dnc: s.dnc, sale: s.sale, hotkey: '' });
    for (const s of camp) map.set(s.id, { id: s.id, name: s.name, callback: s.callback, dnc: s.dnc, sale: s.sale, hotkey: s.hotkey && s.hotkey !== 'N' ? s.hotkey : '' });
    return [...map.values()].sort((x, y) => x.id.localeCompare(y.id));
  }

  async dispo(user, { status, callbackAt, callbackUserOnly = false, comments = '', pauseAfter = false }) {
    return this.serial('agent:' + user, async () => {
      const k = this.knex;
      let a = await this.agentRow(user);
      if (!a) throw httpError(404, 'Not logged in.');
      await this.dropThird(a);
      if (a.status === 'INCALL') {
        const call = a.call_id ? await k('auto_calls').where('call_id', a.call_id).first() : null;
        if (call) { try { await this.driver.hangup(call.call_id); } catch { /* gone */ } await this.endAgentCall(call, 'AGENT'); }
        else await this.toDispo(a, new Date());
        a = await this.agentRow(user);
      }
      if (a.status !== 'DISPO') throw httpError(409, 'There is no call to disposition.');
      status = String(status || '').toUpperCase();
      const allowed = await this.availableStatuses(a.campaign_id);
      const st = allowed.find(s => s.id === status);
      if (!st) throw httpError(400, 'Choose one of the campaign dispositions.');
      const now = new Date();
      const lead = a.lead_id ? await k('leads').where('lead_id', a.lead_id).first() : null;
      if (lead) {
        const upd = { status, user, modify_date: now };
        if (comments) upd.comments = String(comments).slice(0, 1000);
        await k('leads').where('lead_id', lead.lead_id).update(upd);
        await k('callbacks').where({ lead_id: lead.lead_id }).whereIn('status', ['LIVE', 'ACTIVE']).update({ status: 'INACTIVE' });
        if (st.callback === 'Y') {
          const when = toDate(callbackAt);
          if (!when || when < new Date(now.getTime() - 60000)) throw httpError(400, 'Pick a callback date and time in the future.');
          await k('callbacks').insert({
            lead_id: lead.lead_id, list_id: lead.list_id, campaign_id: a.campaign_id, status: 'ACTIVE', lead_status: status, user,
            recipient: callbackUserOnly ? 'USERONLY' : 'ANYONE', callback_time: when, entry_time: now, comments: String(comments || '').slice(0, 255)
          });
        }
        if (st.dnc === 'Y') {
          const exists = await k('dnc').where({ phone_number: lead.phone_number, campaign_id: '' }).first();
          if (!exists) await k('dnc').insert({ phone_number: lead.phone_number, campaign_id: '', list_id: lead.list_id, reason: 'Agent disposition', added_by: user, created_at: now });
        }
      }
      if (a.log_id) await k('call_log').where('call_id', a.log_id).update({ status, comments: String(comments || '').slice(0, 255) });
      // finish the agent_log cycle
      await this.closeSegment(a, now);
      await k('agent_log').where('agent_log_id', a.agent_log_id).update({ status });
      const campaign = await this.campaign(a.campaign_id);
      const wrap = Number(campaign?.wrapup_seconds || 0);
      const manualOnly = campaign?.dial_method === 'MANUAL' && !String(a.closer_campaigns || '').trim();
      const goPause = pauseAfter || manualOnly || campaign?.pause_after_dispo === 'Y' || wrap > 0 || a.phone_state !== 'UP';
      const code = wrap > 0 && !pauseAfter ? 'WRAPUP' : (a.phone_state !== 'UP' ? 'PHONE' : '');
      const next = { ...a, status: goPause ? 'PAUSED' : 'READY' };
      const logId = await this.openLog(next, { paused: goPause, subStatus: code }, now);
      await k('live_agents').where('user', user).update({
        status: next.status, pause_code: goPause ? code : '', agent_log_id: logId, call_id: '', log_id: '', lead_id: null, ingroup_id: '', last_result: status, last_state_change: now
      });
      this.publishAdmin({ event: 'agent-status', user, status: next.status });
      await this.pushAgent(user);
      return this.snapshot(user);
    });
  }

  async transfer(user, ingroupId) {
    return this.serial('agent:' + user, async () => {
      const k = this.knex;
      const a = await this.agentRow(user);
      if (!a || a.status !== 'INCALL') throw httpError(409, 'You are not on a call.');
      const call = await k('auto_calls').where('call_id', a.call_id).first();
      if (!call || call.status !== 'INCALL') throw httpError(409, 'The customer is not connected.');
      const group = await this.ingroup(ingroupId);
      if (!group || group.active !== 'Y') throw httpError(400, 'Choose an active in-group.');
      const campaign = await this.campaign(a.campaign_id);
      const allowed = String(campaign?.xfer_groups || '').split(/\s+/).filter(Boolean);
      if (allowed.length && !allowed.includes(ingroupId)) throw httpError(403, 'This campaign cannot transfer to ' + ingroupId + '.');
      const now = new Date();
      await this.driver.hold(call.call_id, group.moh);
      await this.stopRecording(call);
      await k('call_log').where('call_id', call.log_id).update({ end_time: now, length_in_sec: secondsBetween(call.call_time, now), talk_sec: secondsBetween(call.answer_time || call.call_time, now), term_reason: 'XFER' });
      const logId = `${call.call_id}.x${Date.now().toString(36)}`;
      await k('call_log').insert({ call_id: logId, channel_id: call.call_id, direction: 'IN', lead_id: call.lead_id, list_id: call.list_id, campaign_id: a.campaign_id, ingroup_id: ingroupId, did: call.did || '', phone_number: call.phone_number, status: 'QUEUE', call_date: now, answer_time: now });
      await k('auto_calls').where('call_id', call.call_id).update({ status: 'QUEUE', ingroup_id: ingroupId, user: '', log_id: logId, queue_time: now, queue_priority: Number(group.queue_priority) || 0, recording: 'N', last_update: now });
      await k('live_agents').where('user', user).update({ last_result: 'XFER' });
      await this.toDispo(await this.agentRow(user), now);
      this.publishAdmin({ event: 'call-queued', callId: call.call_id, ingroup: ingroupId });
      return this.snapshot(user);
    });
  }

  // ---- agent transfers (user group "Agent Transfer" permissions) -------------
  async xferContext(user, flag, { needCall = true } = {}) {
    const k = this.knex;
    const a = await this.agentRow(user);
    if (!a || a.status !== 'INCALL') throw httpError(409, 'You are not on a call.');
    const { user: u, group } = await groups.groupOf(k, user);
    if (flag && !groups.xferAllowed(group, flag)) throw httpError(403, 'Your user group is not allowed to do this transfer.');
    const call = a.call_id ? await k('auto_calls').where('call_id', a.call_id).first() : null;
    if (needCall && (!call || call.status !== 'INCALL')) throw httpError(409, 'The customer is not connected.');
    const campaign = await this.campaign(a.campaign_id);
    return { a, u, group, call, campaign };
  }

  async transferPresets(campaignId) {
    return this.knex('campaign_presets').whereIn('campaign_id', [campaignId, '---ALL---']).orderBy('id');
  }

  // A preset (by id) or, with Dial Override, any typed number.
  async resolveXferTarget({ group, campaign }, { preset, number }) {
    if (preset) {
      const p = (await this.transferPresets(campaign.campaign_id)).find(r => r.id === String(preset));
      if (!p) throw httpError(400, 'Unknown transfer preset ' + preset + '.');
      return { number: digits(p.preset_number), dtmf: p.preset_dtmf || '', label: p.preset_hide_number === 'Y' ? p.id : p.preset_number };
    }
    if (!groups.xferAllowed(group, 'agent_xfer_dial_override')) throw httpError(403, 'Your user group may only transfer to campaign presets.');
    const n = digits(number);
    if (n.length < 3 || n.length > 20) throw httpError(400, 'Enter a number of 3 to 20 digits.');
    return { number: n, dtmf: '', label: n };
  }

  async xferDial(campaign, target) {
    const carrier = await this.resolveCarrier(campaign);
    if (!carrier) throw httpError(503, 'No active carrier is configured. Add one under Admin > Carriers.');
    return {
      dialString: this.buildDialString(carrier, campaign, { phone_code: '', phone_number: target.number }),
      callerId: await this.resolveCallerId(campaign, target.number)
    };
  }

  // The customer leg leaves the dialer (blind transfer, voicemail drop, leave 3-way).
  async handOff(a, call, termReason, result) {
    const k = this.knex;
    const now = new Date();
    await this.stopRecording(call);
    try { this.driver.release?.(call.call_id); } catch { /* ignore */ }
    await k('auto_calls').where('call_id', call.call_id).delete();
    await k('call_log').where('call_id', call.log_id).update({
      end_time: now, length_in_sec: secondsBetween(call.call_time, now), talk_sec: secondsBetween(call.answer_time || call.call_time, now), term_reason: termReason
    });
    await k('live_agents').where('user', a.user).update({ last_result: result, xfer_call_id: '', xfer_number: '', xfer_state: '' });
    await this.toDispo(await this.agentRow(a.user), now);
    this.publishAdmin({ event: 'call-transferred', callId: call.call_id, user: a.user, how: termReason });
  }

  async blindTransferNumber(user, target) {
    return this.serial('agent:' + user, async () => {
      const ctx = await this.xferContext(user, 'agent_xfer_blind_transfer');
      if (ctx.a.xfer_state) throw httpError(409, 'Finish the 3-way call first.');
      const t = await this.resolveXferTarget(ctx, target);
      const { dialString, callerId } = await this.xferDial(ctx.campaign, t);
      await this.driver.blindTransfer(ctx.call.call_id, dialString, callerId);
      await this.handOff(ctx.a, ctx.call, 'BLINDXFER', 'XFER');
      return this.snapshot(user);
    });
  }

  async leaveVoicemail(user) {
    return this.serial('agent:' + user, async () => {
      const ctx = await this.xferContext(user, 'agent_xfer_vm_transfer');
      if (ctx.a.xfer_state) throw httpError(409, 'Finish the 3-way call first.');
      await this.driver.playMessage(ctx.call.call_id, ctx.campaign?.am_message_exten || 'vm-goodbye');
      await this.handOff(ctx.a, ctx.call, 'VMDROP', 'AL');
      return this.snapshot(user);
    });
  }

  // Dial a third party into the agent's conference; park=true puts the customer on hold first.
  async dialThird(user, target, { park = false } = {}) {
    return this.serial('agent:' + user, async () => {
      const k = this.knex;
      const ctx = await this.xferContext(user, park ? 'agent_xfer_park_customer_dial' : 'agent_xfer_dial_with_customer');
      if (ctx.a.xfer_state) throw httpError(409, 'A 3-way call is already in progress.');
      const t = await this.resolveXferTarget(ctx, target);
      const { dialString, callerId } = await this.xferDial(ctx.campaign, t);
      const xferId = this.newCallId();
      if (park) await this.driver.hold(ctx.call.call_id, 'default');
      await k('live_agents').where('user', user).update({ xfer_call_id: xferId, xfer_number: t.label, xfer_state: park ? 'PARKED_DIALING' : 'DIALING' });
      this.xferDtmf.set(xferId, t.dtmf);
      try {
        await this.driver.originateThird({ xferId, dialString, conf: ctx.a.conf_exten, callerId, timeoutSec: 45 });
      } catch (err) {
        this.xferDtmf.delete(xferId);
        await k('live_agents').where('user', user).update({ xfer_call_id: '', xfer_number: '', xfer_state: '' });
        if (park) await this.driver.bridge(ctx.call.call_id, ctx.a.conf_exten).catch(() => {});
        throw httpError(502, 'Could not dial ' + t.label + ': ' + err.message);
      }
      await this.pushAgent(user);
      return this.snapshot(user);
    });
  }

  async agentByXfer(xferId) {
    return xferId ? this.knex('live_agents').where('xfer_call_id', xferId).first() : null;
  }

  async onXferAnswered({ xferId }) {
    const a = await this.agentByXfer(xferId);
    if (!a) { try { await this.driver.hangupThird(xferId); } catch { /* ignore */ } return; }
    const parked = a.xfer_state.startsWith('PARKED_');
    await this.knex('live_agents').where('user', a.user).update({ xfer_state: parked ? 'PARKED_UP' : 'UP' });
    const dtmf = this.xferDtmf.get(xferId);
    this.xferDtmf.delete(xferId);
    if (dtmf) {
      const send = async () => { for (const part of dtmf.split(',')) { if (part) await this.driver.sendDtmf(xferId, part).catch(() => {}); await new Promise(r => setTimeout(r, 1000)); } };
      send();
    }
    await this.pushAgent(a.user);
  }

  async onXferHangup({ xferId, reason }) {
    this.xferDtmf.delete(xferId);
    const a = await this.agentByXfer(xferId);
    if (!a) return;
    await this.knex('live_agents').where('user', a.user).update({ xfer_call_id: '', xfer_number: '', xfer_state: a.xfer_state.startsWith('PARKED_') && a.status === 'INCALL' ? 'PARKED' : '' });
    this.bus?.publish('agent:' + a.user, { type: 'xfer-ended', reason: reason || 'NORMAL' });
    await this.pushAgent(a.user);
  }

  async hangupThirdParty(user) {
    return this.serial('agent:' + user, async () => {
      const a = await this.agentRow(user);
      if (!a || !a.xfer_call_id) throw httpError(409, 'There is no third party on the line.');
      await this.driver.hangupThird(a.xfer_call_id);
      return this.snapshot(user);
    });
  }

  // Park the customer on hold during a 3-way (or any call) / bring them back.
  async parkCustomer(user) {
    return this.serial('agent:' + user, async () => {
      const ctx = await this.xferContext(user, 'agent_xfer_park_3way');
      if (ctx.a.xfer_state.startsWith('PARKED')) return this.snapshot(user);
      await this.driver.hold(ctx.call.call_id, 'default');
      await this.knex('live_agents').where('user', user).update({ xfer_state: ctx.a.xfer_state ? 'PARKED_' + ctx.a.xfer_state : 'PARKED' });
      await this.pushAgent(user);
      return this.snapshot(user);
    });
  }

  async grabCustomer(user) {
    return this.serial('agent:' + user, async () => {
      const ctx = await this.xferContext(user, null);
      if (!ctx.a.xfer_state.startsWith('PARKED')) return this.snapshot(user);
      await this.driver.bridge(ctx.call.call_id, ctx.a.conf_exten);
      await this.knex('live_agents').where('user', user).update({ xfer_state: ctx.a.xfer_state.replace(/^PARKED_?/, '') });
      await this.pushAgent(user);
      return this.snapshot(user);
    });
  }

  // Agent drops out; customer and third party keep talking in a conference of their own.
  async leaveThreeWay(user) {
    return this.serial('agent:' + user, async () => {
      const ctx = await this.xferContext(user, 'agent_xfer_consultative');
      if (ctx.a.xfer_state !== 'UP') throw httpError(409, 'Leave 3-way needs the customer and the third party both on the line.');
      const used = new Set((await this.knex('live_agents').select('conf_exten')).map(r => r.conf_exten));
      let conf;
      do conf = String(8700000 + crypto.randomInt(99999)); while (used.has(conf));
      await this.driver.moveToConference(ctx.call.call_id, ctx.a.xfer_call_id, conf);
      await this.handOff(ctx.a, ctx.call, 'LEAVE3WAY', 'XFER');
      return this.snapshot(user);
    });
  }

  // End any third-party leg the agent still has (dispo, logout, phone dropped).
  async dropThird(a) {
    if (!a?.xfer_call_id) return;
    this.xferDtmf.delete(a.xfer_call_id);
    try { await this.driver.hangupThird(a.xfer_call_id); } catch { /* gone */ }
    await this.knex('live_agents').where('user', a.user).update({ xfer_call_id: '', xfer_number: '', xfer_state: '' });
  }

  async record(user, on) {
    const a = await this.agentRow(user);
    if (!a || a.status !== 'INCALL') throw httpError(409, 'You are not on a call.');
    const call = await this.knex('auto_calls').where('call_id', a.call_id).first();
    if (!call || call.status !== 'INCALL') throw httpError(409, 'The customer is not connected.');
    const campaign = await this.campaign(a.campaign_id);
    if (campaign && campaign.recording === 'NEVER') throw httpError(403, 'Recording is disabled for this campaign.');
    if (on) await this.startRecording(call, user); else await this.stopRecording(call);
    await this.pushAgent(user);
    return this.snapshot(user);
  }

  async dtmf(user, digitsText) {
    const a = await this.agentRow(user);
    if (!a || a.status !== 'INCALL') throw httpError(409, 'You are not on a call.');
    await this.driver.sendDtmf(a.call_id, digitsText);
    return { ok: true };
  }

  async updateLead(user, leadId, fields) {
    const a = await this.agentRow(user);
    if (!a || String(a.lead_id) !== String(leadId)) throw httpError(403, 'You can only edit the lead you are working.');
    const allowed = ['title', 'first_name', 'last_name', 'address1', 'city', 'state', 'postal_code', 'country_code', 'alt_phone', 'email', 'comments', 'vendor_lead_code'];
    const upd = {};
    for (const key of allowed) if (key in fields) upd[key] = String(fields[key] ?? '').slice(0, key === 'comments' ? 1000 : 100);
    if (!Object.keys(upd).length) return this.snapshot(user);
    upd.modify_date = new Date();
    await this.knex('leads').where('lead_id', leadId).update(upd);
    return this.snapshot(user);
  }

  async startRecording(call, user = '') {
    if (call.recording === 'Y') return;
    const k = this.knex;
    const now = new Date();
    const filename = `${formatStamp(now, this.tz).replace(/[-: ]/g, '').slice(0, 14)}_${call.phone_number || 'unknown'}_${user || call.user || 'nouser'}_${call.call_id.slice(0, 8)}`;
    try {
      const location = await this.driver.startRecording(call.call_id, filename);
      await k('recordings').insert({ call_id: call.log_id || call.call_id, lead_id: call.lead_id, user: user || call.user || '', filename, location: this.cfg.telephony.recordingUrlBase ? this.cfg.telephony.recordingUrlBase.replace(/\/$/, '') + '/' + filename + '.wav' : location, start_time: now });
      await k('auto_calls').where('call_id', call.call_id).update({ recording: 'Y' });
    } catch (err) {
      this.log.warn?.(`[engine] recording failed ${call.call_id}: ${err.message}`);
    }
  }

  async stopRecording(call) {
    const k = this.knex;
    const fresh = await k('auto_calls').where('call_id', call.call_id).first();
    if (!fresh || fresh.recording !== 'Y') return;
    try { await this.driver.stopRecording(call.call_id); } catch { /* channel gone */ }
    const now = new Date();
    const rec = await k('recordings').where('call_id', fresh.log_id || fresh.call_id).whereNull('end_time').orderBy('recording_id', 'desc').first();
    if (rec) await k('recordings').where('recording_id', rec.recording_id).update({ end_time: now, length_in_sec: secondsBetween(rec.start_time, now) });
    await k('auto_calls').where('call_id', call.call_id).update({ recording: 'N' });
  }

  // ---------------------------------------------------------------------
  // CALL EVENTS
  // ---------------------------------------------------------------------
  async onRinging({ callId }) {
    await this.knex('auto_calls').where({ call_id: callId, status: 'SENT' }).update({ status: 'RINGING', last_update: new Date() });
  }

  async onAnswered({ callId, amd }) {
    const k = this.knex;
    const call = await k('auto_calls').where('call_id', callId).first();
    if (!call) { try { await this.driver.hangup(callId); } catch { /* ignore */ } return; }
    const now = new Date();
    const campaign = await this.campaign(call.campaign_id);
    await this.bumpStats(call.campaign_id, 'answers');
    await k('call_log').where('call_id', call.log_id).update({ answer_time: now });
    if (amd === 'MACHINE' && campaign?.amd === 'Y' && call.manual !== 'Y') {
      try { await this.driver.hangup(callId); } catch { /* ignore */ }
      await this.finishUnattended(call, 'AA', 'AMD');
      return;
    }
    await k('auto_calls').where('call_id', callId).update({ status: 'LIVE', answer_time: now, queue_time: now, last_update: now });
    if (call.manual === 'Y' && call.user) {
      const a = await this.agentRow(call.user);
      if (!a || a.call_id !== callId) {
        try { await this.driver.hangup(callId); } catch { /* ignore */ }
        await this.finishUnattended(call, 'ERI', 'AGENT_GONE');
        return;
      }
      await this.connectToAgent({ ...call, status: 'LIVE', answer_time: now }, a, now);
      return;
    }
    const fresh = await k('auto_calls').where('call_id', callId).first();
    await this.routeCall(fresh);
  }

  async onFailed({ callId, reason }) {
    const k = this.knex;
    const call = await k('auto_calls').where('call_id', callId).first();
    if (!call) return;
    const status = { NA: 'NA', B: 'B', CONG: 'CONG', DC: 'DC', ERI: 'ERI' }[reason] || 'NA';
    if (call.manual === 'Y' && call.user) {
      const a = await this.agentRow(call.user);
      await k('auto_calls').where('call_id', callId).delete();
      const now = new Date();
      await k('call_log').where('call_id', call.log_id).update({ end_time: now, length_in_sec: secondsBetween(call.call_time, now), status, term_reason: reason });
      await k('leads').where('lead_id', call.lead_id).update({ status, modify_date: now });
      if (a && a.call_id === callId) {
        await k('live_agents').where('user', a.user).update({ last_result: status });
        await this.serial('agent:' + a.user, async () => this.toDispo(await this.agentRow(a.user), now));
      }
      return;
    }
    await this.finishUnattended(call, status, reason);
  }

  // A call that ended without reaching an agent.
  async finishUnattended(call, status, termReason) {
    const k = this.knex;
    const now = new Date();
    await k('auto_calls').where('call_id', call.call_id).delete();
    this.menus.delete(call.call_id);
    await k('call_log').where('call_id', call.log_id || call.call_id).update({
      end_time: now, length_in_sec: secondsBetween(call.call_time, now), queue_seconds: call.queue_time ? secondsBetween(call.queue_time, now) : 0, status, term_reason: termReason
    });
    if (call.lead_id) {
      const lead = await k('leads').where('lead_id', call.lead_id).first();
      if (lead) {
        await k('leads').where('lead_id', call.lead_id).update({ status, modify_date: now, user: '' });
        const cb = await k('callbacks').where({ lead_id: call.lead_id, status: 'LIVE' }).first();
        if (cb) await k('callbacks').where('callback_id', cb.callback_id).update({ status: 'ACTIVE', callback_time: new Date(now.getTime() + 30 * 60000) });
      }
    }
    this.publishAdmin({ event: 'call-ended', callId: call.call_id, status });
  }

  async onHangup({ callId, cause }) {
    const k = this.knex;
    const call = await k('auto_calls').where('call_id', callId).first();
    if (!call) return;
    if (call.status === 'INCALL' && call.user) {
      await this.endAgentCall(call, 'CALLER');
      return;
    }
    if (call.status === 'SENT' || call.status === 'RINGING') {
      if (call.manual === 'Y') return this.onFailed({ callId, reason: 'NA' });
      return this.finishUnattended(call, 'NA', cause || 'NOANSWER');
    }
    if (call.status === 'IVR') return this.finishUnattended(call, 'IVRXIT', 'ABANDON');
    // Answered but never reached an agent: an abandoned call / drop.
    if (call.direction === 'OUT' && call.status === 'LIVE') await this.bumpStats(call.campaign_id, 'drops');
    return this.finishUnattended(call, call.direction === 'IN' || call.status === 'QUEUE' ? 'DROP' : 'DROP', 'ABANDON');
  }

  // Customer leg of an agent call ended (either side hung up).
  async endAgentCall(call, who) {
    const k = this.knex;
    const now = new Date();
    await this.stopRecording(call);
    const fresh = await k('auto_calls').where('call_id', call.call_id).first();
    if (!fresh) return;
    await k('auto_calls').where('call_id', call.call_id).delete();
    await k('call_log').where('call_id', fresh.log_id).update({
      end_time: now, length_in_sec: secondsBetween(fresh.call_time, now), talk_sec: secondsBetween(fresh.answer_time || fresh.call_time, now), term_reason: who
    });
    const a = await this.agentRow(fresh.user);
    if (!a || a.call_id !== fresh.call_id) return;
    if (a.remote === 'Y') {
      // Remote agents have no agent screen: auto-disposition and make ready.
      try { await this.driver.hangupAgent(a.user); } catch { /* ignore */ }
      if (fresh.lead_id) await k('leads').where('lead_id', fresh.lead_id).update({ status: 'RA', modify_date: now });
      await k('call_log').where('call_id', fresh.log_id).update({ status: 'RA' });
      await this.closeSegment(a, now);
      await k('agent_log').where('agent_log_id', a.agent_log_id).update({ status: 'RA' });
      const logId = await this.openLog({ ...a, status: 'READY' }, { paused: false }, now);
      await k('live_agents').where('user', a.user).update({ status: 'READY', call_id: '', log_id: '', lead_id: null, agent_log_id: logId, last_state_change: now, last_call_finish: now });
      return;
    }
    await this.toDispo(a, now);
    this.bus?.publish('agent:' + a.user, { type: 'hangup', who });
  }

  // ---- routing --------------------------------------------------------------
  async routeCall(call) {
    if (!call || !['LIVE', 'QUEUE'].includes(call.status)) return false;
    const k = this.knex;
    let q = k('live_agents').whereIn('status', ['READY', 'CLOSER']).where(w => w.where('phone_state', 'UP').orWhere('remote', 'Y'));
    let order = 'longest_wait_time';
    if (call.status === 'QUEUE') {
      const g = await this.ingroup(call.ingroup_id);
      if (g && g.next_agent_call === 'NONE') return false;
      if (g && g.next_agent_call && g.next_agent_call !== 'NEXT') order = g.next_agent_call;
      if (call.user) q = q.where('user', call.user);
      else q = q.where('closer_campaigns', 'like', `% ${call.ingroup_id} %`);
    } else {
      const c = await this.campaign(call.campaign_id);
      order = c?.next_agent_call || order;
      q = q.where('campaign_id', call.campaign_id);
    }
    if (order === 'fewest_calls') q = q.orderBy('calls_today', 'asc').orderBy('last_state_change', 'asc');
    else if (order === 'oldest_call_finish') q = q.orderByRaw('CASE WHEN last_call_finish IS NULL THEN 0 ELSE 1 END').orderBy('last_call_finish', 'asc');
    else if (order === 'oldest_call_start') q = q.orderByRaw('CASE WHEN last_call_time IS NULL THEN 0 ELSE 1 END').orderBy('last_call_time', 'asc');
    else if (order === 'random') q = q.orderByRaw(this.hopper.randomOrder());
    else q = q.orderBy('last_state_change', 'asc');
    const candidates = await q.limit(10);
    const now = new Date();
    for (const cand of candidates) {
      const claimed = await k('live_agents').where({ user: cand.user }).whereIn('status', ['READY', 'CLOSER'])
        .update({ status: 'INCALL', call_id: call.call_id, log_id: call.log_id, lead_id: call.lead_id, ingroup_id: call.ingroup_id || '', last_result: '', last_state_change: now, last_call_time: now, calls_today: Number(cand.calls_today || 0) + 1 });
      if (claimed !== 1) continue;
      // close the waiting segment from the pre-claim state
      await this.closeSegment(cand, now);
      await k('agent_log').where('agent_log_id', cand.agent_log_id).update({ talk_epoch: now, lead_id: call.lead_id, call_id: call.call_id });
      const ok = await this.connectToAgent(call, { ...cand, status: 'INCALL' }, now);
      return ok;
    }
    return false;
  }

  async connectToAgent(call, agent, now) {
    const k = this.knex;
    try {
      if (agent.remote === 'Y') {
        const ra = await k('remote_agents').where('user', agent.user).first();
        await this.driver.originateAgent({ user: agent.user, dialString: ra?.dial_string || `Local/${agent.conf_exten}@wave-external`, conf: agent.conf_exten });
      }
      await this.driver.bridge(call.call_id, agent.conf_exten);
    } catch (err) {
      this.log.warn?.(`[engine] bridge ${call.call_id} -> ${agent.user} failed: ${err.message}`);
      await k('live_agents').where('user', agent.user).update({ status: 'READY', call_id: '', log_id: '', lead_id: null, last_state_change: now });
      await k('agent_log').where('agent_log_id', agent.agent_log_id).update({ talk_epoch: null, wait_epoch: now });
      await this.finishUnattended(call, 'ERI', 'BRIDGE_FAIL');
      await this.pushAgent(agent.user);
      return false;
    }
    const u = await k('users').where('user', agent.user).first();
    await k('auto_calls').where('call_id', call.call_id).update({ status: 'INCALL', user: agent.user, last_update: now });
    await k('call_log').where('call_id', call.log_id).update({ user: agent.user, user_group: u ? u.user_group : '', queue_seconds: call.queue_time ? secondsBetween(call.queue_time, now) : 0, status: 'INCALL' });
    if (call.lead_id) await k('leads').where('lead_id', call.lead_id).update({ user: agent.user, status: 'INCALL' });
    const campaign = await this.campaign(agent.campaign_id);
    const group = call.ingroup_id ? await this.ingroup(call.ingroup_id) : null;
    if (campaign?.recording === 'ALLCALLS' || group?.recording === 'ALLCALLS') await this.startRecording({ ...call, user: agent.user }, agent.user);
    this.publishAdmin({ event: 'call-connected', callId: call.call_id, user: agent.user });
    await this.pushAgent(agent.user);
    return true;
  }

  // ---- inbound ------------------------------------------------------------
  async onInbound({ callId, did, cid }) {
    const k = this.knex;
    const now = new Date();
    const number = digits(cid);
    const didRow = await k('dids').where({ did_pattern: did, active: 'Y' }).first() || await k('dids').where({ did_pattern: 'default', active: 'Y' }).first();
    await k('call_log').insert({ call_id: callId, channel_id: callId, direction: 'IN', did, phone_number: number, status: 'INBND', call_date: now, answer_time: now });
    if (!didRow) {
      await k('call_log').where('call_id', callId).update({ end_time: now, status: 'DROP', term_reason: 'NO_DID' });
      try { await this.driver.hangup(callId); } catch { /* ignore */ }
      return;
    }
    if (didRow.filter_phone_group_id) {
      const hit = await k('filter_phone_numbers').where({ group_id: didRow.filter_phone_group_id, phone_number: number }).first();
      if (hit) {
        await k('call_log').where('call_id', callId).update({ end_time: now, status: 'FILTER', term_reason: 'FPG' });
        try { await this.driver.hangup(callId); } catch { /* ignore */ }
        return;
      }
    }
    await k('auto_calls').insert({ call_id: callId, log_id: callId, direction: 'IN', did, phone_number: number, status: 'IVR', call_time: now, answer_time: now, last_update: now });
    await this.routeInbound(callId, didRow.route, didRow.route === 'GROUP' ? didRow.group_id : didRow.route === 'AGENT' ? didRow.user : didRow.menu_id, { fallbackGroup: didRow.group_id });
  }

  async routeInbound(callId, route, target, { fallbackGroup = '' } = {}) {
    const k = this.knex;
    const call = await k('auto_calls').where('call_id', callId).first();
    if (!call) return;
    route = String(route || 'HANGUP').toUpperCase();
    if (route === 'GROUP') return this.enqueue(call, target);
    if (route === 'AGENT') return this.enqueue(call, fallbackGroup || '', { user: target });
    if (route === 'MENU' || route === 'IVR') {
      const menu = await k('call_menus').where({ menu_id: target, active: 'Y' }).first();
      if (!menu) return this.enqueue(call, fallbackGroup);
      let options = [];
      try { options = JSON.parse(menu.options_json || '[]'); } catch { options = []; }
      this.menus.set(callId, menu.menu_id);
      await k('auto_calls').where('call_id', callId).update({ status: 'IVR' });
      try { await this.driver.menu(callId, { prompt: menu.prompt, timeout: menu.timeout, options }); }
      catch { return this.finishUnattended(call, 'IVRXIT', 'MENU_FAIL'); }
      return;
    }
    if (route === 'VOICEMAIL') {
      try { await this.driver.voicemail(callId, target); } catch { /* ignore */ }
      return this.finishUnattended(call, 'VM', 'VOICEMAIL');
    }
    try { await this.driver.hangup(callId); } catch { /* ignore */ }
    return this.finishUnattended(call, 'DROP', 'HANGUP');
  }

  async onMenuDigit({ callId, digit }) {
    const menuId = this.menus.get(callId);
    if (!menuId) return;
    const menu = await this.knex('call_menus').where('menu_id', menuId).first();
    let options = [];
    try { options = JSON.parse(menu?.options_json || '[]'); } catch { options = []; }
    const opt = options.find(o => o.digit === String(digit).toLowerCase()) || options.find(o => o.digit === (digit === 't' ? 't' : 'i')) || options.find(o => o.digit === 't');
    this.menus.delete(callId);
    if (!opt) {
      const call = await this.knex('auto_calls').where('call_id', callId).first();
      try { await this.driver.hangup(callId); } catch { /* ignore */ }
      if (call) await this.finishUnattended(call, 'IVRXIT', 'NO_OPTION');
      return;
    }
    await this.routeInbound(callId, opt.route, opt.target);
  }

  async enqueue(call, ingroupId, { user = '' } = {}) {
    const k = this.knex;
    const now = new Date();
    const group = await this.ingroup(ingroupId);
    if (!user && (!group || group.active !== 'Y')) {
      try { await this.driver.hangup(call.call_id); } catch { /* ignore */ }
      return this.finishUnattended(call, 'DROP', 'NO_GROUP');
    }
    if (group && !(await this.callTimeOpen(group.call_time_id, now))) {
      return this.dropAction(call, group, group.after_hours_action, group.after_hours_target, 'AFTHRS');
    }
    // find or create the lead for the caller
    let lead = null;
    const listId = group?.list_id || '999';
    if (call.lead_id) lead = await k('leads').where('lead_id', call.lead_id).first();
    if (!lead && call.phone_number) lead = await k('leads').where({ phone_number: call.phone_number, list_id: listId }).orderBy('lead_id', 'desc').first();
    if (!lead) {
      const id = await this.insertId('leads', { list_id: listId, status: 'INBND', phone_number: call.phone_number || '0', entry_date: now, modify_date: now }, 'lead_id');
      lead = { lead_id: id, list_id: listId };
    }
    await k('auto_calls').where('call_id', call.call_id).update({
      status: 'QUEUE', ingroup_id: ingroupId || '', campaign_id: group?.campaign_id || '', lead_id: lead.lead_id, list_id: lead.list_id, user, queue_time: now,
      queue_priority: Number(group?.queue_priority) || 0, last_update: now
    });
    await k('call_log').where('call_id', call.log_id || call.call_id).update({ ingroup_id: ingroupId || '', campaign_id: group?.campaign_id || '', lead_id: lead.lead_id, list_id: lead.list_id, status: 'QUEUE' });
    try { await this.driver.hold(call.call_id, group?.moh || 'default'); } catch (err) { this.log.warn?.(`[engine] hold ${call.call_id}: ${err.message}`); }
    this.publishAdmin({ event: 'call-queued', callId: call.call_id, ingroup: ingroupId });
    const fresh = await k('auto_calls').where('call_id', call.call_id).first();
    await this.routeCall(fresh);
  }

  async dropAction(call, group, action, target, status) {
    action = String(action || 'HANGUP').toUpperCase();
    if (action === 'IN_GROUP' && target && target !== group.group_id) {
      await this.knex('auto_calls').where('call_id', call.call_id).update({ user: '' });
      return this.enqueue({ ...call, user: '' }, target);
    }
    if (action === 'VOICEMAIL' && target) {
      try { await this.driver.voicemail(call.call_id, target); } catch { /* ignore */ }
      return this.finishUnattended(call, status === 'AFTHRS' ? 'AFTHRS' : 'DROP', 'VOICEMAIL');
    }
    try { await this.driver.hangup(call.call_id); } catch { /* ignore */ }
    return this.finishUnattended(call, status, status === 'AFTHRS' ? 'AFTERHOURS' : 'QUEUETIMEOUT');
  }

  // ---------------------------------------------------------------------
  // TICK
  // ---------------------------------------------------------------------
  async tick(now = new Date()) {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const t = now.getTime();
      if (t - this.lastRemote >= 5000) { this.lastRemote = t; await this.syncRemoteAgents(now); }
      await this.wrapups(now);
      await this.timeouts(now);
      if (t - this.lastAdapt >= this.cfg.dialer.adaptEverySec * 1000) { this.lastAdapt = t; await this.adapt(now); }
      const refill = t - this.lastHopper >= this.cfg.dialer.hopperEverySec * 1000;
      if (refill) this.lastHopper = t;
      await this.autoDial(now, refill);
      await this.routeWaiting();
      if (t - this.lastStats >= 10000) { this.lastStats = t; await this.serverStats(now); }
    } finally {
      this.ticking = false;
    }
  }

  async wrapups(now) {
    const k = this.knex;
    const rows = await k('live_agents').where({ status: 'PAUSED', pause_code: 'WRAPUP' });
    for (const a of rows) {
      const c = await this.campaign(a.campaign_id);
      if (secondsBetween(a.last_state_change, now) >= Number(c?.wrapup_seconds || 0) && a.phone_state === 'UP') {
        await this.ready(a.user).catch(() => {});
      }
    }
  }

  async timeouts(now) {
    const k = this.knex;
    // outbound answered calls waiting too long for an agent -> DROP
    const live = await k('auto_calls').where({ direction: 'OUT', status: 'LIVE' });
    for (const c of live) {
      const camp = await this.campaign(c.campaign_id);
      if (secondsBetween(c.answer_time, now) >= Number(camp?.drop_call_seconds ?? 5)) {
        await this.safe(c.call_id, async () => {
          const fresh = await k('auto_calls').where({ call_id: c.call_id, status: 'LIVE' }).first();
          if (!fresh) return;
          try { await this.driver.hangup(c.call_id); } catch { /* ignore */ }
          await this.bumpStats(c.campaign_id, 'drops');
          await this.finishUnattended(fresh, 'DROP', 'DROP_TIMEOUT');
        });
      }
    }
    // inbound queue timeouts -> drop action
    const queued = await k('auto_calls').where('status', 'QUEUE');
    for (const c of queued) {
      const g = await this.ingroup(c.ingroup_id);
      const limit = g ? Number(g.drop_call_seconds) : 60;
      if (limit > 0 && secondsBetween(c.queue_time, now) >= limit) {
        await this.safe(c.call_id, async () => {
          const fresh = await k('auto_calls').where({ call_id: c.call_id, status: 'QUEUE' }).first();
          if (!fresh) return;
          if (g) await this.dropAction(fresh, g, g.drop_action, g.drop_target, 'DROP');
          else { try { await this.driver.hangup(c.call_id); } catch { /* ignore */ } await this.finishUnattended(fresh, 'DROP', 'QUEUETIMEOUT'); }
        });
      }
    }
    // calls that never got a final event (lost AMI events)
    const stale = await k('auto_calls').whereIn('status', ['SENT', 'RINGING']).where('call_time', '<', new Date(now.getTime() - this.cfg.dialer.staleCallSec * 1000));
    for (const c of stale) await this.safe(c.call_id, () => this.onFailed({ callId: c.call_id, reason: 'ERI' }));
    // web agents that stopped polling (closed browser) are logged out
    const dead = await k('live_agents').where('remote', 'N').whereNotIn('status', ['INCALL']).where('last_update', '<', new Date(now.getTime() - 120000));
    for (const a of dead) await this.safe('agent:' + a.user, async () => { const f = await this.agentRow(a.user); if (f && f.status !== 'INCALL') await this.logoutInternal(f, 'TIMEOUT'); });
    // shift enforcement ALL / ADMIN_EXEMPT: agents are logged out when their shift ends (never mid-call)
    const onShift = await k('live_agents').where('remote', 'N').whereIn('status', ['READY', 'PAUSED', 'CLOSER']);
    for (const a of onShift) {
      const { user: u, group } = await groups.groupOf(k, a.user);
      if (groups.shiftRule(group, u) !== 'ALL') continue;
      if (await groups.shiftOpen(k, group, now, this.tz)) continue;
      await this.safe('agent:' + a.user, async () => {
        const f = await this.agentRow(a.user);
        if (f && ['READY', 'PAUSED', 'CLOSER'].includes(f.status)) { await this.logoutInternal(f, 'SHIFT'); this.log.info?.(`[engine] ${a.user}: shift ended, logged out`); }
      });
    }
  }

  async adapt(now) {
    const k = this.knex;
    const campaigns = await k('campaigns').where('active', 'Y').whereIn('dial_method', ['ADAPT_HARD_LIMIT', 'ADAPT_AVG', 'ADAPT_TAPERED']);
    const day = dayKey(now, this.tz);
    for (const c of campaigns) {
      const st = await k('dial_stats').where({ campaign_id: c.campaign_id, day }).first();
      const answers = Number(st?.answers || 0), drops = Number(st?.drops || 0);
      const dropPct = answers ? (drops / answers) * 100 : 0;
      let target = Number(c.adaptive_dropped_pct) || 3;
      if (c.dial_method === 'ADAPT_TAPERED') {
        // allow more drops early in the shift, tapering to the target at the end of the call time
        const ct = await k('call_times').where('id', c.call_time_id).first();
        const start = hhmmToMinutes(ct?.start || '00:00'), end = hhmmToMinutes(ct?.end || '23:59');
        const nowMin = localMinutes(now, this.tz);
        const span = Math.max(1, (end - start + 1440) % 1440 || 1440);
        const left = Math.min(1, Math.max(0, ((end - nowMin + 1440) % 1440) / span));
        target = target * (1 + left);
      }
      const base = Number(c.auto_dial_level) || 1;
      let level = c.current_dial_level !== null && c.current_dial_level !== undefined ? Number(c.current_dial_level) : base;
      const max = Math.max(base, Number(c.adaptive_max_level) || 3);
      const ready = Number((await k('live_agents').where({ campaign_id: c.campaign_id }).whereIn('status', ['READY', 'CLOSER']).count({ n: '*' }).first()).n);
      const active = Number((await k('live_agents').where({ campaign_id: c.campaign_id }).whereNotIn('status', ['PAUSED']).count({ n: '*' }).first()).n);
      if (c.dial_method === 'ADAPT_HARD_LIMIT' && dropPct >= target) level = 1;
      else if (dropPct > target) level = Math.max(1, level - (c.dial_method === 'ADAPT_AVG' ? 0.1 : 0.25));
      else if (active > 0 && ready / active > 0.3) level = Math.min(max, level + 0.2);
      else if (active > 0 && ready === 0) level = Math.max(1, level - 0.05);
      level = Math.round(level * 100) / 100;
      if (level !== Number(c.current_dial_level)) await k('campaigns').where('campaign_id', c.campaign_id).update({ current_dial_level: level });
    }
  }

  async autoDial(now, refill) {
    const k = this.knex;
    const campaigns = await k('campaigns').where('active', 'Y');
    for (const c of campaigns) {
      const agents = await k('live_agents').where('campaign_id', c.campaign_id);
      if (refill && agents.length) await this.hopper.fill(c, now).catch(err => this.log.warn?.('[hopper]', err.message));
      if (!AUTO_METHODS.has(c.dial_method) || !agents.length) continue;
      if (!(await this.callTimeOpen(c.call_time_id, now))) continue;
      const level = c.dial_method === 'RATIO' ? Number(c.auto_dial_level) : Number(c.current_dial_level ?? c.auto_dial_level);
      if (!(level > 0)) continue;
      const ready = agents.filter(a => (a.status === 'READY' || a.status === 'CLOSER') && (a.phone_state === 'UP' || a.remote === 'Y')).length;
      const busy = agents.filter(a => a.status === 'INCALL' || a.status === 'DISPO' || a.status === 'QUEUE').length;
      const pending = Number((await k('auto_calls').where({ campaign_id: c.campaign_id, direction: 'OUT', manual: 'N' }).whereIn('status', PENDING).count({ n: '*' }).first()).n);
      const lines = c.available_only_tally === 'Y'
        ? Math.floor(ready * level) - pending
        : Math.floor((ready + busy) * level) - pending - busy;
      if (ready === 0 || lines <= 0) continue;
      // Without a carrier nothing can be dialed; skip rather than burn leads.
      if (!(await this.resolveCarrier(c))) {
        const last = this.carrierWarned?.get(c.campaign_id) || 0;
        if (Date.now() - last > 60000) {
          (this.carrierWarned ||= new Map()).set(c.campaign_id, Date.now());
          this.log.warn?.(`[engine] campaign ${c.campaign_id}: no active carrier, auto-dial skipped`);
          this.publishAdmin({ event: 'warning', campaign: c.campaign_id, message: 'No active carrier: add one under Admin > Carriers.' });
        }
        continue;
      }
      let toDial = Math.min(lines, 50);
      while (toDial > 0) {
        let h = await this.hopper.take(c.campaign_id);
        if (!h) { await this.hopper.fill(c, now); h = await this.hopper.take(c.campaign_id); }
        if (!h) break;
        const lead = await k('leads').where('lead_id', h.lead_id).first();
        if (!lead) continue;
        if (c.use_internal_dnc !== 'N' && await this.isDnc(lead.phone_number, c.campaign_id)) {
          await k('leads').where('lead_id', lead.lead_id).update({ status: 'DNCL', modify_date: now });
          continue;
        }
        await this.dialLead({ campaign: c, lead, source: h.source });
        toDial--;
      }
    }
  }

  async routeWaiting() {
    const k = this.knex;
    const waiting = await k('auto_calls').whereIn('status', ['LIVE', 'QUEUE']).where('manual', 'N').orderBy('queue_priority', 'desc').orderBy('queue_time', 'asc').limit(200);
    for (const c of waiting) {
      if (c.status === 'LIVE' && c.direction === 'OUT' && c.user) continue;
      await this.safe(c.call_id, async () => {
        const fresh = await k('auto_calls').where('call_id', c.call_id).first();
        if (fresh && ['LIVE', 'QUEUE'].includes(fresh.status)) await this.routeCall(fresh);
      });
    }
  }

  async syncRemoteAgents(now) {
    const k = this.knex;
    const remotes = await k('remote_agents');
    for (const r of remotes) {
      const live = await this.agentRow(r.user);
      const want = r.status === 'ACTIVE' && r.campaign_id;
      if (want && !live) {
        const u = await k('users').where({ user: r.user, active: 'Y' }).first();
        if (!u) continue;
        const camp = await this.campaign(r.campaign_id);
        if (!camp || camp.active !== 'Y') continue;
        const conf = r.conf_exten || await this.allocateConference();
        const row = { user: r.user, campaign_id: r.campaign_id, status: 'READY', pause_code: '', conf_exten: conf, phone: '', phone_state: 'UP', closer_campaigns: camp.closer_campaigns ? ` ${camp.closer_campaigns.trim()} ` : '', remote: 'Y', login_time: now, last_state_change: now, last_update: now, calls_today: 0 };
        await k('live_agents').insert(row);
        const logId = await this.openLog(row, { paused: false }, now);
        await k('live_agents').where('user', r.user).update({ agent_log_id: logId });
        await k('user_log').insert({ user: r.user, event: 'LOGIN', campaign_id: r.campaign_id, user_group: u.user_group, event_time: now });
      } else if (!want && live && live.remote === 'Y' && live.status !== 'INCALL') {
        await this.logoutInternal(live, 'REMOTE_OFF');
      }
    }
  }

  async serverStats(now) {
    const k = this.knex;
    const st = this.driver.status();
    const agents = Number((await k('live_agents').count({ n: '*' }).first()).n);
    let disk = '';
    try { const s = fs.statfsSync('/'); disk = Math.round((1 - s.bavail / s.blocks) * 100) + '%'; } catch { /* not supported */ }
    const load = os.loadavg()[0];
    const cpus = os.cpus().length || 1;
    const id = this.cfg.telephony.serverId;
    const upd = { channels: st.channels || 0, agents, load: String(Math.round((load / cpus) * 100)), cpu: Math.min(100, Math.round((load / cpus) * 100)) + '%', disk, ami_state: st.connected ? 'UP' : 'DOWN', heartbeat_at: now };
    const n = await k('servers').where('id', id).update(upd);
    if (!n) await k('servers').insert({ id, name: 'Dialer server ' + id, ip: '', active: 'Y', ...upd, updated_at: now });
  }

  // ---------------------------------------------------------------------
  // agent screen snapshot
  // ---------------------------------------------------------------------
  async snapshot(user) {
    const k = this.knex;
    const a = await this.agentRow(user);
    if (!a) return { loggedIn: false };
    const campaign = await this.campaign(a.campaign_id);
    const call = a.call_id ? await k('auto_calls').where('call_id', a.call_id).first() : null;
    const lead = a.lead_id ? await k('leads').where('lead_id', a.lead_id).first() : null;
    let script = null;
    const group = a.ingroup_id ? await this.ingroup(a.ingroup_id) : null;
    const scriptId = (group && group.script_id) || campaign?.script_id;
    if (scriptId && lead) {
      const s = await k('scripts').where({ id: scriptId, active: 'Y' }).first();
      if (s) script = { id: s.id, name: s.name, color: s.color, text: fillScript(s.text, lead, a, campaign) };
    }
    const callbacks = await k('callbacks').where({ user, recipient: 'USERONLY', status: 'ACTIVE' }).where('callback_time', '<=', new Date()).count({ n: '*' }).first();
    const recording = call && call.recording === 'Y';
    return {
      loggedIn: true,
      agent: {
        user: a.user, campaign: a.campaign_id, campaignName: campaign?.campaign_name || '', dialMethod: campaign?.dial_method || '', status: a.status, pauseCode: a.pause_code,
        conf: a.conf_exten, phone: a.phone, phoneState: a.phone_state, callsToday: Number(a.calls_today || 0), since: toDate(a.last_state_change)?.toISOString(),
        closers: String(a.closer_campaigns || '').trim().split(/\s+/).filter(Boolean), lastResult: a.last_result || '', recordingMode: campaign?.recording || 'NEVER'
      },
      xfer: { state: a.xfer_state || '', number: a.xfer_number || '' },
      call: call ? {
        callId: call.call_id, direction: call.direction, status: call.status, phone: call.phone_number, ingroup: call.ingroup_id, did: call.did,
        started: toDate(call.call_time)?.toISOString(), answered: toDate(call.answer_time)?.toISOString(), recording
      } : (a.status === 'DISPO' ? { ended: true, ingroup: a.ingroup_id } : null),
      lead: lead ? publicLead(lead) : null,
      script,
      callbacksDue: Number(callbacks?.n || 0)
    };
  }
}

function publicLead(l) {
  return {
    leadId: String(l.lead_id), listId: l.list_id, status: l.status, phone: l.phone_number, phoneCode: l.phone_code, title: l.title, first: l.first_name, last: l.last_name,
    address1: l.address1, city: l.city, state: l.state, postalCode: l.postal_code, countryCode: l.country_code, altPhone: l.alt_phone, email: l.email,
    comments: l.comments, vendorLeadCode: l.vendor_lead_code, calledCount: Number(l.called_count || 0)
  };
}

// VICIdial script variables: --A--first_name--B--
function fillScript(text, lead, agent, campaign) {
  const vars = { ...lead, lead_id: String(lead.lead_id), user: agent.user, campaign: campaign?.campaign_id || '', campaign_name: campaign?.campaign_name || '' };
  return String(text || '').replace(/--A--([a-z0-9_]+)--B--/gi, (m, key) => {
    const v = vars[key.toLowerCase()];
    return v === null || v === undefined ? '' : String(v);
  });
}

module.exports = { DialerEngine, fillScript };
