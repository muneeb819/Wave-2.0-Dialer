'use strict';
// User group policy: the VICIdial "Modify a Users Group" settings, enforced.
const net = require('node:net');
const { localMinutes, hhmmToMinutes, inWindow, dayKey } = require('../lib/util');

const ADMIN_LEVEL = 8;

const words = text => String(text || '').split(/\s+/).filter(Boolean);

// Space separated ID list with the VICIdial wildcards.
function listAllows(list, id, all = ['---ALL---', 'ALL-CAMPAIGNS', '-ALL-CAMPAIGNS-', 'ALL-GROUPS', '--ALL--']) {
  const items = words(list);
  if (items.some(x => all.includes(x))) return true;
  return items.includes(String(id));
}

async function groupOf(knex, userOrRow) {
  const u = typeof userOrRow === 'string' ? await knex('users').where('user', userOrRow).first() : userOrRow;
  if (!u) return { user: null, group: null };
  const group = await knex('user_groups').where('id', u.user_group).first();
  return { user: u, group: group || null };
}

function localWeekday(date, timeZone) {
  const key = dayKey(date, timeZone); // YYYY-MM-DD in the dialer zone
  return new Date(key + 'T12:00:00Z').getUTCDay(); // 0 = Sunday
}

// Is "now" inside one of the shifts? Shifts that cross midnight count for the day they start on.
function inShift(shifts, now, timeZone) {
  const minutes = localMinutes(now, timeZone);
  const today = localWeekday(now, timeZone);
  const yesterday = (today + 6) % 7;
  return shifts.some(s => {
    const start = hhmmToMinutes(s.start), end = hhmmToMinutes(s.end);
    if (start === null || end === null) return false;
    const days = String(s.weekdays || '0123456');
    if (start <= end) return days.includes(String(today)) && inWindow(minutes, start, end);
    // overnight shift: evening part belongs to today, early-morning part to yesterday's shift
    return (days.includes(String(today)) && minutes >= start) || (days.includes(String(yesterday)) && minutes <= end);
  });
}

// Shift enforcement: OFF | START (must log in during a shift) | ALL (also logged out when it ends) | ADMIN_EXEMPT (ALL, level 8+ exempt)
function shiftRule(group, user) {
  const mode = group?.shift_enforcement || 'OFF';
  if (mode === 'OFF') return 'OFF';
  if (mode === 'ADMIN_EXEMPT') return Number(user?.user_level) >= ADMIN_LEVEL ? 'OFF' : 'ALL';
  return mode;
}

async function shiftOpen(knex, group, now, timeZone) {
  const ids = words(group?.group_shifts);
  if (!ids.length) return false;
  const shifts = await knex('shifts').whereIn('id', ids);
  return inShift(shifts, now, timeZone);
}

function timeclockRequired(group, user) {
  const mode = group?.forced_timeclock_login || 'N';
  if (mode === 'Y') return true;
  if (mode === 'ADMIN_EXEMPT') return Number(user?.user_level) < ADMIN_LEVEL;
  return false;
}

// IP lists: "---DISABLED---" or an IP list ID whose ips are addresses or CIDR ranges.
function ipMatches(ip, entry) {
  const addr = String(ip || '').replace(/^::ffff:/, '');
  const [base, bits] = entry.split('/');
  if (!bits) return addr === base.replace(/^::ffff:/, '');
  const family = net.isIPv4(base) ? 'ipv4' : net.isIPv6(base) ? 'ipv6' : null;
  if (!family || !net.isIP(addr)) return false;
  try {
    const list = new net.BlockList();
    list.addSubnet(base, Number(bits), family);
    return list.check(addr, net.isIPv4(addr) ? 'ipv4' : 'ipv6');
  } catch { return false; }
}

async function ipAllowed(knex, listId, ip) {
  if (!listId || listId === '---DISABLED---') return true;
  const list = await knex('ip_lists').where('id', listId).first();
  if (!list) return false; // a missing list fails closed
  const entries = String(list.ips || '').split(/[\s,]+/).filter(Boolean);
  return entries.some(e => ipMatches(ip, e));
}

function reportAllowed(group, reportName) {
  const allowed = String(group?.allowed_reports || 'ALL REPORTS');
  if (/ALL REPORTS/i.test(allowed)) return true;
  return allowed.split(',').map(x => x.trim().toLowerCase()).filter(Boolean).includes(String(reportName || '').trim().toLowerCase());
}

// Which user groups' data an admin/manager may see.
function adminGroupFilter(group) {
  const list = words(group?.admin_viewable_groups || '---ALL---');
  if (!list.length || list.includes('---ALL---')) return null; // no restriction
  return list;
}

const xferAllowed = (group, flag) => (group ? group[flag] !== 'N' : true);

module.exports = { listAllows, groupOf, inShift, shiftRule, shiftOpen, timeclockRequired, ipAllowed, ipMatches, reportAllowed, adminGroupFilter, xferAllowed, words, ADMIN_LEVEL };
