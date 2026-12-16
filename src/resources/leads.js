'use strict';
const { parse } = require('csv-parse');
const { Readable } = require('node:stream');
const { digits, httpError, formatStamp } = require('../lib/util');

// Column aliases accepted in lead files (header row optional).
const HEADER_ALIASES = {
  phone_number: ['phone_number', 'phone', 'phonenumber', 'number', 'telephone', 'mobile'],
  phone_code: ['phone_code', 'country_code_dial', 'dial_code'],
  first_name: ['first_name', 'firstname', 'first', 'fname'],
  last_name: ['last_name', 'lastname', 'last', 'lname', 'surname'],
  title: ['title'],
  vendor_lead_code: ['vendor_lead_code', 'vendor_id', 'lead_code', 'external_id'],
  source_id: ['source_id', 'source'],
  address1: ['address1', 'address', 'street'],
  city: ['city', 'town'],
  state: ['state', 'province', 'region'],
  postal_code: ['postal_code', 'zip', 'zipcode', 'postcode'],
  country_code: ['country_code', 'country'],
  alt_phone: ['alt_phone', 'phone2', 'alternate_phone'],
  email: ['email', 'email_address'],
  comments: ['comments', 'notes', 'comment'],
  gmt_offset: ['gmt_offset', 'gmt', 'utc_offset']
};
// VICIdial "standard format" when there is no header row.
const STANDARD_ORDER = ['vendor_lead_code', 'source_id', 'list_id_ignored', 'phone_code', 'phone_number', 'title', 'first_name', 'middle_ignored', 'last_name', 'address1',
  'address2_ignored', 'address3_ignored', 'city', 'state', 'province_ignored', 'postal_code', 'country_code', 'gender_ignored', 'dob_ignored', 'alt_phone', 'email', 'security_ignored', 'comments'];
const LIMITS = { phone_code: 10, first_name: 50, last_name: 50, title: 10, vendor_lead_code: 50, source_id: 50, address1: 100, city: 50, state: 10, postal_code: 20, country_code: 3, alt_phone: 20, email: 100, comments: 1000 };

class LeadService {
  constructor(knex, { timezone = 'UTC', audit } = {}) {
    this.knex = knex;
    this.tz = timezone;
    this.audit = audit || (async () => {});
  }

  ui(l) {
    return {
      id: String(l.lead_id), phone: l.phone_number, phoneCode: l.phone_code || '', first: l.first_name || '', last: l.last_name || '', list: String(l.list_id), status: l.status,
      lastCall: l.last_local_call_time ? formatStamp(l.last_local_call_time, this.tz) : '', campaign: l.campaign_id || l.list_campaign || '', calledCount: Number(l.called_count || 0),
      email: l.email || '', city: l.city || '', state: l.state || '', postalCode: l.postal_code || '', comments: l.comments || '', vendorLeadCode: l.vendor_lead_code || '',
      altPhone: l.alt_phone || '', address1: l.address1 || '', title: l.title || '', sourceId: l.source_id || '', gmtOffset: l.gmt_offset === null || l.gmt_offset === undefined ? '' : String(l.gmt_offset)
    };
  }

  async search({ search = '', list = '', status = '', campaign = '', limit = 100, offset = 0 } = {}) {
    const k = this.knex;
    limit = Math.min(Math.max(Number(limit) || 100, 1), 1000);
    offset = Math.max(Number(offset) || 0, 0);
    const q = k('leads').leftJoin('lists', 'lists.list_id', 'leads.list_id');
    if (list) q.where('leads.list_id', list);
    if (status) q.where('leads.status', String(status).toUpperCase());
    if (campaign) q.where('lists.campaign_id', campaign);
    const term = String(search).trim().slice(0, 60);
    if (term) {
      const d = digits(term);
      q.where(w => {
        if (d.length >= 3) w.orWhere('leads.phone_number', 'like', `%${d}%`).orWhere('leads.alt_phone', 'like', `%${d}%`);
        if (/^\d+$/.test(term)) w.orWhere('leads.lead_id', Number(term));
        w.orWhere('leads.first_name', 'like', `%${term}%`).orWhere('leads.last_name', 'like', `%${term}%`).orWhere('leads.vendor_lead_code', term).orWhere('leads.email', term);
      });
    }
    const total = Number((await q.clone().count({ n: '*' }).first()).n);
    const rows = await q.select('leads.*', 'lists.campaign_id as list_campaign').orderBy('leads.lead_id', 'desc').limit(limit).offset(offset);
    return { total, rows: rows.map(r => this.ui(r)) };
  }

  async get(id) {
    const k = this.knex;
    const l = await k('leads').leftJoin('lists', 'lists.list_id', 'leads.list_id').where('leads.lead_id', id).select('leads.*', 'lists.campaign_id as list_campaign').first();
    if (!l) throw httpError(404, 'Lead not found.');
    const calls = await k('call_log').where('lead_id', id).orderBy('call_date', 'desc').limit(50);
    const recordings = await k('recordings').where('lead_id', id).orderBy('start_time', 'desc').limit(50);
    const callbacks = await k('callbacks').where('lead_id', id).orderBy('callback_time', 'desc').limit(20);
    return {
      lead: this.ui(l),
      calls: calls.map(c => ({ callId: c.call_id, date: formatStamp(c.call_date, this.tz), direction: c.direction, campaign: c.campaign_id, ingroup: c.ingroup_id, user: c.user, status: c.status, length: Number(c.length_in_sec || 0), term: c.term_reason })),
      recordings: recordings.map(r => ({ id: String(r.recording_id), date: formatStamp(r.start_time, this.tz), user: r.user, length: Number(r.length_in_sec || 0), filename: r.filename })),
      callbacks: callbacks.map(c => ({ id: String(c.callback_id), when: formatStamp(c.callback_time, this.tz), status: c.status, user: c.user, recipient: c.recipient, comments: c.comments }))
    };
  }

  normalize(input, { partial = false } = {}) {
    const row = {};
    const map = { phone: 'phone_number', phoneCode: 'phone_code', first: 'first_name', last: 'last_name', list: 'list_id', status: 'status', email: 'email', city: 'city', state: 'state',
      postalCode: 'postal_code', comments: 'comments', vendorLeadCode: 'vendor_lead_code', altPhone: 'alt_phone', address1: 'address1', title: 'title', sourceId: 'source_id', gmtOffset: 'gmt_offset' };
    for (const [ui, db] of Object.entries(map)) {
      if (!(ui in input)) continue;
      let v = input[ui] === null || input[ui] === undefined ? '' : String(input[ui]).trim();
      if (db === 'phone_number' || db === 'alt_phone' || db === 'phone_code') v = digits(v);
      if (db === 'status') v = v.toUpperCase().slice(0, 10);
      if (db === 'gmt_offset') { v = v === '' ? null : Number(v); if (v !== null && (!Number.isFinite(v) || v < -12 || v > 14)) throw httpError(400, 'gmtOffset must be between -12 and 14.'); }
      else if (LIMITS[db]) v = v.slice(0, LIMITS[db]);
      row[db] = v;
    }
    if (!partial || 'phone_number' in row) {
      if (!row.phone_number || row.phone_number.length < 3 || row.phone_number.length > 18) throw httpError(400, 'Phone number must be 3 to 18 digits.');
    }
    return row;
  }

  async create(input, actor) {
    const k = this.knex;
    const row = this.normalize(input);
    if (!row.list_id) throw httpError(400, 'Choose a list.');
    const list = await k('lists').where('list_id', row.list_id).first();
    if (!list) throw httpError(400, 'Unknown list.');
    row.status = row.status || 'NEW';
    row.entry_date = new Date(); row.modify_date = new Date();
    const res = k.dialect === 'mssql' ? await k('leads').insert(row, ['lead_id']) : await k('leads').insert(row);
    const id = typeof res[0] === 'object' ? res[0].lead_id : res[0];
    await this.audit(actor, 'leads', 'ADD', String(id), row.phone_number);
    return (await this.get(id)).lead;
  }

  async update(id, input, actor) {
    const k = this.knex;
    const existing = await k('leads').where('lead_id', id).first();
    if (!existing) throw httpError(404, 'Lead not found.');
    const row = this.normalize(input, { partial: true });
    if (row.list_id && !(await k('lists').where('list_id', row.list_id).first())) throw httpError(400, 'Unknown list.');
    row.modify_date = new Date();
    await k('leads').where('lead_id', id).update(row);
    await this.audit(actor, 'leads', 'MODIFY', String(id), JSON.stringify(row).slice(0, 500));
    return (await this.get(id)).lead;
  }

  async remove(id, actor) {
    const n = await this.knex('leads').where('lead_id', id).delete();
    if (!n) throw httpError(404, 'Lead not found.');
    await this.knex('hopper').where('lead_id', id).delete();
    await this.audit(actor, 'leads', 'DELETE', String(id), '');
  }

  // ---- bulk import ---------------------------------------------------------
  async import(buffer, { listId, delimiter = 'comma', duplicates = 'skip', status = 'NEW', dupScope = 'list', dncCheck = true, phoneCode = '' }, actor) {
    const k = this.knex;
    const list = await k('lists').where('list_id', listId).first();
    if (!list) throw httpError(400, 'Choose a destination list.');
    let delim = { comma: ',', tab: '\t', pipe: '|' }[delimiter];
    if (!delim) {
      // auto: pick the most frequent of tab, pipe, comma on the first line
      const first = buffer.subarray(0, 4096).toString('utf8').split(/\r?\n/)[0] || '';
      const counts = [['\t', (first.match(/\t/g) || []).length], ['|', (first.match(/\|/g) || []).length], [',', (first.match(/,/g) || []).length]];
      counts.sort((a, b) => b[1] - a[1]);
      delim = counts[0][1] > 0 ? counts[0][0] : ',';
    }
    status = String(status || 'NEW').toUpperCase().slice(0, 10);
    const parser = Readable.from(buffer).pipe(parse({ delimiter: delim, relax_column_count: true, skip_empty_lines: true, trim: true, bom: true, max_record_size: 65536 }));
    let mapping = null;
    const result = { total: 0, inserted: 0, updated: 0, duplicates: 0, invalid: 0, dnc: 0, errors: [] };
    let batch = [];
    const flush = async () => {
      if (!batch.length) return;
      await k.transaction(async trx => {
        for (const row of batch) await trx('leads').insert(row);
      });
      result.inserted += batch.length;
      batch = [];
    };
    const seen = new Set();
    for await (const record of parser) {
      if (!mapping) {
        const header = detectHeader(record);
        mapping = header || STANDARD_ORDER;
        if (header) continue;
        if (!/\d{3,}/.test(record[4] || '') && record.some(c => /\d{7,}/.test(c))) {
          // Not standard format and no header: use the first column holding a phone number.
          const idx = record.findIndex(c => /^\+?[\d\s().-]{7,}$/.test(c));
          mapping = record.map((_, i) => (i === idx ? 'phone_number' : `col${i}_ignored`));
        }
      }
      result.total++;
      if (result.total > 1000000) throw httpError(413, 'A single file may contain at most 1,000,000 leads.');
      const row = {};
      mapping.forEach((field, i) => { if (!field.endsWith('_ignored') && record[i] !== undefined) row[field] = record[i]; });
      const phone = digits(row.phone_number);
      if (phone.length < 3 || phone.length > 18) { result.invalid++; if (result.errors.length < 20) result.errors.push(`Row ${result.total}: invalid phone "${row.phone_number || ''}"`); continue; }
      const lead = { list_id: listId, status, phone_number: phone, phone_code: digits(row.phone_code || phoneCode), entry_date: new Date(), modify_date: new Date() };
      for (const f of Object.keys(LIMITS)) if (row[f] !== undefined && f !== 'phone_code') lead[f] = String(row[f]).slice(0, LIMITS[f]);
      if (row.alt_phone !== undefined) lead.alt_phone = digits(row.alt_phone).slice(0, 20);
      if (row.gmt_offset !== undefined && row.gmt_offset !== '') { const g = Number(row.gmt_offset); if (Number.isFinite(g) && g >= -12 && g <= 14) lead.gmt_offset = g; }
      if (dncCheck && await k('dnc').where({ phone_number: phone, campaign_id: '' }).first()) { result.dnc++; continue; }
      const dupKey = phone;
      if (seen.has(dupKey) && duplicates === 'skip') { result.duplicates++; continue; }
      seen.add(dupKey);
      const dq = k('leads').where('phone_number', phone);
      if (dupScope === 'list') dq.where('list_id', listId);
      else if (dupScope === 'campaign' && list.campaign_id) dq.whereIn('list_id', k('lists').select('list_id').where('campaign_id', list.campaign_id));
      const dup = dupScope === 'none' ? null : await dq.first();
      if (dup) {
        if (duplicates === 'update') {
          const upd = { ...lead };
          delete upd.entry_date; delete upd.list_id; delete upd.status;
          await k('leads').where('lead_id', dup.lead_id).update(upd);
          result.updated++;
        } else result.duplicates++;
        continue;
      }
      batch.push(lead);
      if (batch.length >= 500) await flush();
    }
    await flush();
    await this.audit(actor, 'leads', 'LOAD', listId, JSON.stringify({ ...result, errors: undefined }));
    return result;
  }

  // ---- DNC ----------------------------------------------------------------------
  async dncList({ search = '', limit = 200 } = {}) {
    const q = this.knex('dnc').orderBy('dnc_id', 'desc').limit(Math.min(Number(limit) || 200, 1000));
    if (search) q.where('phone_number', 'like', `%${digits(search)}%`);
    const total = Number((await this.knex('dnc').count({ n: '*' }).first()).n);
    const rows = await q;
    return { total, rows: rows.map(r => ({ phone: r.phone_number, campaign: r.campaign_id, list: r.list_id, reason: r.reason, comments: r.comments, added: r.created_at ? formatStamp(r.created_at, this.tz) : '', addedBy: r.added_by })) };
  }

  async dncAdd({ phone, campaign = '', list = '', reason = '', comments = '' }, actor) {
    const number = digits(phone);
    if (number.length < 3 || number.length > 18) throw httpError(400, 'Phone number must be 3 to 18 digits.');
    const exists = await this.knex('dnc').where({ phone_number: number, campaign_id: campaign || '' }).first();
    if (exists) throw httpError(409, 'That number is already on the DNC list.');
    await this.knex('dnc').insert({ phone_number: number, campaign_id: String(campaign || '').slice(0, 20), list_id: String(list || '').slice(0, 20), reason: String(reason).slice(0, 50), comments: String(comments).slice(0, 255), added_by: actor.user, created_at: new Date() });
    await this.knex('hopper').whereIn('lead_id', this.knex('leads').select('lead_id').where('phone_number', number)).delete();
    await this.audit(actor, 'dnc', 'ADD', number, reason);
    return { phone: number };
  }

  async dncRemove(phone, campaign, actor) {
    const n = await this.knex('dnc').where({ phone_number: digits(phone), campaign_id: campaign || '' }).delete();
    if (!n) throw httpError(404, 'Number not found on the DNC list.');
    await this.audit(actor, 'dnc', 'DELETE', digits(phone), '');
  }
}

function detectHeader(record) {
  const norm = record.map(c => String(c).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  const mapping = norm.map(name => {
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) if (aliases.includes(name)) return field;
    return `${name || 'x'}_ignored`;
  });
  return mapping.includes('phone_number') ? mapping : null;
}

module.exports = { LeadService, detectHeader };
