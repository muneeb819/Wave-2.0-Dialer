'use strict';
// Lead hopper (VICIdial AST_VDhopper equivalent): keeps a queue of dialable
// leads per campaign so the auto-dialer never has to search the lead table
// while agents are waiting.
const { parseStatusList, hhmmToMinutes, inWindow, localMinutes } = require('../lib/util');
const { parseRule, applyFilter } = require('./filters');

const GMT_OFFSETS = [];
for (let o = -12; o <= 14; o += 0.25) GMT_OFFSETS.push(Number(o.toFixed(2)));

class Hopper {
  constructor(knex, { timezone = 'UTC', logger = console } = {}) {
    this.knex = knex;
    this.timezone = timezone;
    this.log = logger;
  }

  randomOrder() {
    const d = this.knex.dialect;
    return d === 'mysql' ? 'RAND()' : d === 'mssql' ? 'NEWID()' : 'RANDOM()';
  }

  // Which lead gmt offsets are inside a call-time window right now.
  async windowFor(callTimeId, now) {
    const ct = callTimeId ? await this.knex('call_times').where('id', callTimeId).first() : null;
    if (!ct || ct.active === 'N') return { all: true };
    const start = hhmmToMinutes(ct.start), end = hhmmToMinutes(ct.end);
    const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
    const offsets = GMT_OFFSETS.filter(o => inWindow(((utcMin + o * 60) % 1440 + 1440) % 1440, start, end));
    const defaultOk = inWindow(localMinutes(now, this.timezone), start, end);
    return { all: false, offsets, defaultOk };
  }

  applyWindow(query, win) {
    if (win.all) return query;
    return query.where(q => {
      if (win.offsets.length) q.whereIn('leads.gmt_offset', win.offsets);
      else q.whereRaw('1 = 0');
      if (win.defaultOk) q.orWhereNull('leads.gmt_offset');
    });
  }

  baseQuery(campaign, listIds, now) {
    const k = this.knex;
    const q = k('leads').select('leads.lead_id', 'leads.list_id').whereIn('leads.list_id', listIds)
      .whereNotExists(k('hopper').select(k.raw('1')).whereRaw('hopper.lead_id = leads.lead_id'))
      .whereNotExists(k('auto_calls').select(k.raw('1')).whereRaw('auto_calls.lead_id = leads.lead_id'));
    if (campaign.use_internal_dnc !== 'N') {
      q.whereNotExists(k('dnc').select(k.raw('1')).whereRaw('dnc.phone_number = leads.phone_number')
        .where(w => w.where('dnc.campaign_id', '').orWhere('dnc.campaign_id', campaign.campaign_id)));
    }
    if (Number(campaign.max_attempts) > 0) q.where('leads.called_count', '<', Number(campaign.max_attempts));
    return q;
  }

  applyOrder(query, order) {
    switch (String(order || 'DOWN').toUpperCase()) {
      case 'UP': return query.orderBy('leads.lead_id', 'desc');
      case 'RANDOM': return query.orderByRaw(this.randomOrder());
      case 'OLDEST': return query.orderByRaw('CASE WHEN leads.last_local_call_time IS NULL THEN 0 ELSE 1 END').orderBy('leads.last_local_call_time', 'asc').orderBy('leads.lead_id');
      case 'NEWEST': return query.orderBy('leads.last_local_call_time', 'desc').orderBy('leads.lead_id', 'desc');
      case 'DOWN COUNT': return query.orderBy('leads.called_count', 'asc').orderBy('leads.lead_id');
      case 'UP COUNT': return query.orderBy('leads.called_count', 'desc').orderBy('leads.lead_id', 'desc');
      default: return query.orderBy('leads.lead_id', 'asc');
    }
  }

  async fill(campaign, now = new Date()) {
    const k = this.knex;
    const cid = campaign.campaign_id;
    if (campaign.active !== 'Y' || campaign.dial_method === 'INBOUND_MAN') {
      await k('hopper').where({ campaign_id: cid, status: 'READY' }).delete();
      return { campaign: cid, added: 0, reason: 'inactive' };
    }
    let added = 0;

    // 1. ANYONE callbacks that are due go to the top of the hopper.
    const due = await k('callbacks').where({ campaign_id: cid, status: 'ACTIVE', recipient: 'ANYONE' }).where('callback_time', '<=', now).limit(100);
    for (const cb of due) {
      if (await this.insert({ lead_id: cb.lead_id, campaign_id: cid, list_id: cb.list_id, priority: 50, source: 'C' }, now)) added++;
      await k('callbacks').where('callback_id', cb.callback_id).update({ status: 'LIVE' });
    }

    const current = Number((await k('hopper').where({ campaign_id: cid, status: 'READY' }).count({ n: '*' }).first()).n);
    const target = Math.max(1, Number(campaign.hopper_level) || 50);
    let need = target - current;
    if (need <= 0) return { campaign: cid, added, reason: 'full' };

    const lists = await k('lists').where({ campaign_id: cid, active: 'Y' });
    if (!lists.length) return { campaign: cid, added, reason: 'no active lists' };

    let filter = [];
    if (campaign.lead_filter_id) {
      const row = await k('lead_filters').where('id', campaign.lead_filter_id).first();
      try { filter = row ? parseRule(row.rule) : []; } catch (err) { this.log.warn?.(`[hopper] filter ${campaign.lead_filter_id}: ${err.message}`); }
    }
    const statuses = parseStatusList(campaign.dial_statuses);
    const recycle = await k('lead_recycle').where('active', 'Y').whereIn('campaign_id', [cid, '---ALL---']);

    // Lists grouped by effective call time (a list can override the campaign's).
    const groups = new Map();
    for (const l of lists) {
      const ct = !l.call_time_id || l.call_time_id === 'campaign' ? campaign.call_time_id : l.call_time_id;
      if (!groups.has(ct)) groups.set(ct, []);
      groups.get(ct).push(l.list_id);
    }

    // List mix: share the slots between lists by ratio.
    const mix = await k('list_mix').where('campaign_id', cid).where('ratio', '>', 0);
    const quotas = new Map();
    if (mix.length) {
      const total = mix.reduce((s, m) => s + Number(m.ratio), 0);
      for (const m of mix) quotas.set(String(m.list_id), Math.max(1, Math.round(need * Number(m.ratio) / total)));
    }

    for (const [callTimeId, listIds] of groups) {
      if (need <= 0) break;
      const win = await this.windowFor(callTimeId, now);
      if (!win.all && !win.offsets.length && !win.defaultOk) continue;
      const pick = async (ids, limit) => {
        const picked = [];
        // Recycled leads whose retry delay has passed.
        for (const rule of recycle) {
          if (picked.length >= limit) break;
          const q = this.baseQuery(campaign, ids, now).where('leads.status', rule.status)
            .where('leads.called_count', '<=', Number(rule.attempt_maximum))
            .where('leads.last_local_call_time', '<=', new Date(now.getTime() - Number(rule.attempt_delay) * 60000));
          this.applyWindow(q, win); applyFilter(q, filter, now);
          const rows = await this.applyOrder(q, campaign.lead_order).limit(limit - picked.length);
          rows.forEach(r => picked.push({ ...r, source: 'R' }));
        }
        if (picked.length < limit && statuses.length) {
          const q = this.baseQuery(campaign, ids, now).whereIn('leads.status', statuses);
          this.applyWindow(q, win); applyFilter(q, filter, now);
          const seen = new Set(picked.map(p => String(p.lead_id)));
          const rows = await this.applyOrder(q, campaign.lead_order).limit(limit - picked.length + seen.size);
          rows.filter(r => !seen.has(String(r.lead_id))).slice(0, limit - picked.length).forEach(r => picked.push({ ...r, source: 'S' }));
        }
        return picked;
      };

      const batches = quotas.size
        ? listIds.filter(id => quotas.has(String(id))).map(id => [[id], Math.min(need, quotas.get(String(id)))])
        : [[listIds, need]];
      for (const [ids, limit] of batches) {
        if (need <= 0) break;
        for (const lead of await pick(ids, Math.min(limit, need))) {
          if (await this.insert({ lead_id: lead.lead_id, campaign_id: cid, list_id: lead.list_id, priority: 0, source: lead.source }, now)) { added++; need--; }
        }
      }
    }
    return { campaign: cid, added, reason: added ? 'filled' : 'no dialable leads' };
  }

  async insert(row, now) {
    try {
      await this.knex('hopper').insert({ ...row, status: 'READY', created_at: now });
      return true;
    } catch {
      return false; // already in hopper (unique lead_id)
    }
  }

  // Take the next lead for a campaign (highest priority, then oldest entry).
  async take(campaignId) {
    const k = this.knex;
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = await k('hopper').where({ campaign_id: campaignId, status: 'READY' }).orderBy('priority', 'desc').orderBy('hopper_id', 'asc').first();
      if (!row) return null;
      const n = await k('hopper').where({ hopper_id: row.hopper_id, status: 'READY' }).delete();
      if (n === 1) return row;
    }
    return null;
  }

  async clearCampaign(campaignId) {
    return this.knex('hopper').where('campaign_id', campaignId).delete();
  }
}

module.exports = { Hopper };
