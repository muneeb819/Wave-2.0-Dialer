'use strict';
const { resources } = require('./registry');
const { hashPassword } = require('../auth/passwords');
const { toDate, httpError, newId } = require('../lib/util');
const { parseRule } = require('../dialer/filters');

// Generic CRUD for the collections in registry.js, plus per-resource hooks.
class ResourceService {
  constructor(knex, { audit, bus } = {}) {
    this.knex = knex;
    this.audit = audit || (async () => {});
    this.bus = bus;
  }

  get(key) {
    const r = resources[key];
    if (!r) throw httpError(404, 'Unknown collection ' + key);
    return r;
  }

  // ---- row <-> UI conversion -------------------------------------------
  toUi(r, row) {
    const out = {};
    for (const fld of r.fields) {
      if (fld.writeOnly) continue;
      const v = row[fld.db];
      if (fld.type === 'date') {
        const d = toDate(v);
        out[fld.ui] = d ? d.toISOString() : (r.key === 'punches' ? null : '');
      } else if (fld.type === 'routes') {
        out[fld.ui] = routesToText(v);
      } else if (v === null || v === undefined) {
        out[fld.ui] = '';
      } else if (fld.type === 'num') {
        out[fld.ui] = String(Number(v));
      } else {
        out[fld.ui] = String(v);
      }
    }
    return out;
  }

  fromUi(r, body, { creating }) {
    const row = {};
    for (const fld of r.fields) {
      if (fld.readOnly) continue;
      if (!creating && fld.db === r.pk) continue;
      if (!(fld.ui in body)) {
        if (creating && fld.default !== undefined) row[fld.db] = fld.default;
        continue;
      }
      row[fld.db] = coerce(fld, body[fld.ui]);
    }
    if (creating) {
      for (const fld of r.fields) {
        if (fld.required && (row[fld.db] === undefined || row[fld.db] === '')) throw httpError(400, `${fld.ui} is required.`);
      }
    }
    return row;
  }

  // ---- reads -------------------------------------------------------------
  async list(key) {
    const r = this.get(key);
    const rows = await this.knex(r.table).select('*').orderBy(r.order || r.pk);
    const ui = rows.map(row => this.toUi(r, row));
    if (r.computed) await this.addComputed(r, ui);
    return ui;
  }

  async findRow(r, id) {
    return this.knex(r.table).where(r.pk, id).first();
  }

  async addComputed(r, rows) {
    const k = this.knex;
    if (r.key === 'groups') {
      const counts = await k('users').select('user_group').count({ total: '*' }).groupBy('user_group');
      const active = await k('users').where('active', 'Y').select('user_group').count({ total: '*' }).groupBy('user_group');
      const m = Object.fromEntries(counts.map(c => [c.user_group, Number(c.total)]));
      const a = Object.fromEntries(active.map(c => [c.user_group, Number(c.total)]));
      rows.forEach(row => { row.users = String(m[row.id] || 0); row.active = String(a[row.id] || 0); });
    } else if (r.key === 'lists') {
      const counts = await k('leads').select('list_id').count({ total: '*' }).groupBy('list_id');
      const m = Object.fromEntries(counts.map(c => [String(c.list_id), Number(c.total)]));
      rows.forEach(row => { row.leadsCount = m[row.id] || 0; row.lastCall = row.lastCall ? row.lastCall.replace('T', ' ').slice(0, 19) : ''; });
    } else if (r.key === 'inboundGroups') {
      const q = await k('auto_calls').where('direction', 'IN').whereIn('status', ['QUEUE', 'IVR']).select('ingroup_id').count({ total: '*' }).groupBy('ingroup_id');
      const m = Object.fromEntries(q.map(c => [c.ingroup_id, Number(c.total)]));
      rows.forEach(row => { row.queue = m[row.id] || 0; });
    } else if (r.key === 'fpgGroups') {
      const q = await k('filter_phone_numbers').select('group_id').count({ total: '*' }).groupBy('group_id');
      const m = Object.fromEntries(q.map(c => [c.group_id, Number(c.total)]));
      rows.forEach(row => { row.numbers = m[row.id] || 0; });
    } else if (r.key === 'callMenus') {
      rows.forEach(row => { row.options = row.routes ? row.routes.split(';').filter(Boolean).length : 0; });
    }
  }

  // ---- writes ------------------------------------------------------------
  async create(key, body, actor) {
    const r = this.get(key);
    assertLevel(r, actor);
    const id = String(body[r.uiKey] ?? '').trim();
    if (r.key === 'punches' && !id) body[r.uiKey] = newId('P-');
    const row = this.fromUi(r, { ...body, [r.uiKey]: body[r.uiKey] }, { creating: true });
    if (!row[r.pk]) throw httpError(400, `${r.uiKey} is required.`);
    await this.beforeWrite(r, row, body, actor, null);
    if (await this.findRow(r, row[r.pk])) throw httpError(409, `${row[r.pk]} already exists.`);
    if (hasColumn(r, 'updated_at')) row.updated_at = new Date();
    await this.knex(r.table).insert(row);
    await this.audit(actor, r.section, 'ADD', row[r.pk], summarize(row));
    this.emitChange(r, 'created', row[r.pk]);
    return this.one(r, row[r.pk]);
  }

  async update(key, id, body, actor) {
    const r = this.get(key);
    assertLevel(r, actor);
    const existing = await this.findRow(r, id);
    if (!existing) throw httpError(404, `${id} not found.`);
    const row = this.fromUi(r, body, { creating: false });
    await this.beforeWrite(r, row, body, actor, existing);
    if (hasColumn(r, 'updated_at')) row.updated_at = new Date();
    if (Object.keys(row).length) await this.knex(r.table).where(r.pk, id).update(row);
    await this.audit(actor, r.section, 'MODIFY', id, summarize(row));
    this.emitChange(r, 'updated', id);
    return this.one(r, id);
  }

  async remove(key, id, actor) {
    const r = this.get(key);
    assertLevel(r, actor);
    const existing = await this.findRow(r, id);
    if (!existing) throw httpError(404, `${id} not found.`);
    await this.beforeDelete(r, existing, actor);
    await this.knex(r.table).where(r.pk, id).delete();
    if (r.key === 'fpgGroups') await this.knex('filter_phone_numbers').where('group_id', id).delete();
    await this.audit(actor, r.section, 'DELETE', id, '');
    this.emitChange(r, 'deleted', id);
  }

  async one(r, id) {
    const row = await this.findRow(r, id);
    if (!row) return null;
    const ui = this.toUi(r, row);
    if (r.computed) await this.addComputed(r, [ui]);
    return ui;
  }

  emitChange(r, action, id) {
    if (this.bus) this.bus.publish('admin', { type: 'collection', key: r.key, action, id });
  }

  // ---- hooks -------------------------------------------------------------
  async beforeWrite(r, row, body, actor, existing) {
    if (r.key === 'users') {
      const targetLevel = row.user_level ?? existing?.user_level ?? 1;
      if (Number(targetLevel) > actor.level) throw httpError(403, 'You cannot grant a user level higher than your own.');
      if (existing && Number(existing.user_level) > actor.level) throw httpError(403, 'You cannot modify a user with a higher level than yours.');
      if (existing && existing.user === actor.user && row.active === 'N') throw httpError(400, 'You cannot deactivate your own account.');
      if (body.password) row.pass_hash = await hashPassword(String(body.password));
      else if (!existing) throw httpError(400, 'A password is required for new users.');
      if (!existing) row.created_at = new Date();
      if (row.active === 'N' || body.password) {
        // Revoke sessions when an account is disabled or its password changes.
        await this.knex('sessions').where('user', existing ? existing.user : row.user).delete();
      }
    }
    if (r.key === 'punches') {
      // The server clock is authoritative for timeclock punches.
      if (!existing) { row.punch_in = new Date(); row.punch_out = null; }
      else if (body.out && !existing.punch_out) { row.punch_out = new Date(); delete row.punch_in; }
      else { delete row.punch_in; delete row.punch_out; }
      const user = row.user || existing?.user;
      if (!(await this.knex('users').where('user', user).first())) throw httpError(400, 'Unknown user ' + user);
      if (!existing) {
        const open = await this.knex('timeclock').where({ user }).whereNull('punch_out').first();
        if (open) throw httpError(409, 'This agent is already clocked in.');
      }
    }
    if (r.key === 'filters' && row.rule !== undefined) {
      try { parseRule(row.rule); } catch (e) { throw httpError(400, e.message); }
    }
    if (r.key === 'campaigns' && row.auto_dial_level !== undefined) row.current_dial_level = null;
    if (r.key === 'campaignConfig.statuses' && !row.campaign_id && !existing) row.campaign_id = '---ALL---';
  }

  async beforeDelete(r, existing, actor) {
    if (r.key === 'users' && existing.user === actor.user) throw httpError(400, 'You cannot delete your own account.');
    if (r.key === 'users' && Number(existing.user_level) > actor.level) throw httpError(403, 'You cannot delete a user with a higher level than yours.');
    if (r.key === 'users' && Number(existing.user_level) > actor.level) throw httpError(403, 'You cannot delete a user with a higher level than yours.');
    if (r.key === 'campaigns') {
      const live = await this.knex('live_agents').where('campaign_id', existing.campaign_id).first();
      if (live) throw httpError(409, 'Agents are logged in to this campaign.');
    }
    if (r.key === 'lists') {
      const lead = await this.knex('leads').where('list_id', existing.list_id).first();
      if (lead) throw httpError(409, 'Delete or move the leads in this list first.');
    }
  }
}

function hasColumn(r) {
  // Every editable table in the core migration has updated_at except timeclock.
  return r.table !== 'timeclock';
}

function assertLevel(r, actor) {
  if (!actor || actor.level < r.minLevel) throw httpError(403, 'Your user level cannot change ' + r.key + '.');
}

function coerce(fld, raw) {
  let v = raw === null || raw === undefined ? '' : raw;
  if (fld.type === 'date') {
    const d = toDate(v);
    return d;
  }
  if (fld.type === 'routes') return JSON.stringify(parseRoutes(String(v)));
  v = String(v).trim();
  if (fld.upper) v = v.toUpperCase();
  if (fld.type === 'yn') {
    if (v === '') return 'N';
    const up = v.toUpperCase();
    if (!['Y', 'N'].includes(up)) throw httpError(400, `${fld.ui} must be Y or N.`);
    return up;
  }
  if (fld.type === 'int' || fld.type === 'num') {
    if (v === '') return fld.min !== undefined ? Math.max(0, fld.min) : 0;
    const n = fld.type === 'int' ? Number.parseInt(v, 10) : Number(v);
    if (!Number.isFinite(n)) throw httpError(400, `${fld.ui} must be a number.`);
    if (fld.min !== undefined && n < fld.min) throw httpError(400, `${fld.ui} must be at least ${fld.min}.`);
    if (fld.max !== undefined && n > fld.max) throw httpError(400, `${fld.ui} must be at most ${fld.max}.`);
    return n;
  }
  if (fld.max && v.length > fld.max) throw httpError(400, `${fld.ui} is too long (max ${fld.max}).`);
  if (fld.values && v !== '' && !fld.values.includes(v)) throw httpError(400, `${fld.ui} must be one of ${fld.values.join(', ')}.`);
  if (fld.pattern && !fld.pattern.test(v)) throw httpError(400, `${fld.ui} has an invalid format.`);
  return v;
}

// Call-menu routes: "1=GROUP:FE_IN; 2=AGENT:1001; t=HANGUP"
function parseRoutes(text) {
  const out = [];
  for (const part of text.split(/[;\n]+/).map(s => s.trim()).filter(Boolean)) {
    const m = /^([0-9*#ti])\s*=\s*(GROUP|AGENT|MENU|HANGUP|VOICEMAIL)(?::([A-Za-z0-9_.-]{1,50}))?$/i.exec(part);
    if (!m) throw httpError(400, `Invalid menu route "${part}". Use digit=GROUP:ID, digit=AGENT:USER, digit=MENU:ID or digit=HANGUP.`);
    out.push({ digit: m[1].toLowerCase(), route: m[2].toUpperCase(), target: m[3] || '' });
  }
  return out;
}

function routesToText(json) {
  try {
    const arr = JSON.parse(json || '[]');
    return arr.map(o => `${o.digit}=${o.route}${o.target ? ':' + o.target : ''}`).join('; ');
  } catch { return ''; }
}

function summarize(row) {
  const copy = { ...row };
  delete copy.pass_hash;
  delete copy.updated_at;
  return JSON.stringify(copy).slice(0, 1900);
}

module.exports = { ResourceService, parseRoutes };
