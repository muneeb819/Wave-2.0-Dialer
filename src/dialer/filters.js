'use strict';
// Lead filters. VICIdial stores raw SQL fragments for filters; here a filter
// is a small, safe rule language that compiles to parameterised Knex clauses:
//
//   state IN CA,NV,AZ
//   called_count < 5
//   postal_code LIKE 941%
//   last_called_hours > 72        (hours since last_local_call_time)
//   vendor_lead_code != ''
//
// One condition per line (or separated by " AND "); all must match.

const FIELDS = new Set(['status', 'state', 'city', 'postal_code', 'country_code', 'vendor_lead_code', 'source_id', 'called_count', 'phone_code', 'list_id', 'email', 'last_name', 'first_name', 'gmt_offset']);
const OPS = new Set(['=', '!=', '<', '<=', '>', '>=', 'IN', 'NOT IN', 'LIKE', 'NOT LIKE']);

function parseRule(text) {
  const conditions = [];
  const parts = String(text || '').split(/\r?\n|\s+AND\s+/i).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  for (const part of parts) {
    const m = /^([a-z_]+)\s+(NOT\s+IN|IN|NOT\s+LIKE|LIKE|!=|<=|>=|=|<|>)\s+(.+)$/i.exec(part);
    if (!m) throw new Error(`Invalid filter condition "${part}"`);
    const field = m[1].toLowerCase();
    const op = m[2].toUpperCase().replace(/\s+/g, ' ');
    let value = m[3].trim().replace(/^['"]|['"]$/g, '');
    if (field !== 'last_called_hours' && !FIELDS.has(field)) throw new Error(`Field "${field}" cannot be used in a filter`);
    if (!OPS.has(op)) throw new Error(`Operator "${op}" is not supported`);
    if (op.endsWith('IN')) value = value.split(',').map(v => v.trim()).filter(Boolean);
    conditions.push({ field, op, value });
  }
  return conditions;
}

// Apply parsed conditions to a Knex query on the "leads" table.
function applyFilter(query, conditions, now = new Date()) {
  for (const c of conditions) {
    if (c.field === 'last_called_hours') {
      const hours = Number(c.value);
      if (!Number.isFinite(hours)) throw new Error('last_called_hours needs a number');
      const cutoff = new Date(now.getTime() - hours * 3600 * 1000);
      // "> N hours ago" means the last call is older than the cutoff (or never).
      if (c.op === '>' || c.op === '>=') query.where(q => q.whereNull('leads.last_local_call_time').orWhere('leads.last_local_call_time', c.op === '>' ? '<' : '<=', cutoff));
      else if (c.op === '<' || c.op === '<=') query.where('leads.last_local_call_time', c.op === '<' ? '>' : '>=', cutoff);
      else throw new Error('last_called_hours supports <, <=, >, >=');
      continue;
    }
    const col = 'leads.' + c.field;
    if (c.op === 'IN') query.whereIn(col, c.value);
    else if (c.op === 'NOT IN') query.whereNotIn(col, c.value);
    else if (c.op === 'LIKE') query.where(col, 'like', c.value);
    else if (c.op === 'NOT LIKE') query.whereNot(col, 'like', c.value);
    else query.where(col, c.op === '!=' ? '<>' : c.op, c.value);
  }
  return query;
}

module.exports = { parseRule, applyFilter };
