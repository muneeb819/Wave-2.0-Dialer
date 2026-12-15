'use strict';
const crypto = require('node:crypto');

// Dates come back from MySQL/MSSQL as Date objects and from SQLite as epoch
// milliseconds. Normalise everything through toDate().
function toDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  const d = new Date(typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function secondsBetween(a, b) {
  const da = toDate(a), db = toDate(b);
  if (!da || !db) return 0;
  return Math.max(0, Math.round((db - da) / 1000));
}

// "YYYY-MM-DD HH:MM:SS" in the dialer time zone, as VICIdial screens show.
function formatStamp(value, timeZone) {
  const d = toDate(value);
  if (!d) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(d).reduce((acc, p) => { acc[p.type] = p.value; return acc; }, {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function dayKey(value, timeZone) {
  return formatStamp(value, timeZone).slice(0, 10);
}

// Minutes since local midnight in a given IANA zone.
function localMinutes(date, timeZone) {
  const stamp = formatStamp(date, timeZone);
  return Number(stamp.slice(11, 13)) * 60 + Number(stamp.slice(14, 16));
}

// Start of "today" in the dialer time zone, as a UTC Date.
function startOfLocalDay(date, timeZone) {
  const d = toDate(date) || new Date();
  const stamp = formatStamp(d, timeZone);
  const minutes = localMinutes(d, timeZone);
  const seconds = Number(stamp.slice(17, 19));
  return new Date(d.getTime() - (minutes * 60 + seconds) * 1000 - d.getMilliseconds());
}

function hhmmToMinutes(text) {
  const m = /^(\d{1,2}):?(\d{2})$/.exec(String(text || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

// True when "minutes" (0..1439) is inside [start, end]; supports windows that cross midnight.
function inWindow(minutes, start, end) {
  if (start === null || end === null) return true;
  if (start <= end) return minutes >= start && minutes <= end;
  return minutes >= start || minutes <= end;
}

function newId(prefix = '') {
  return prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
}

function digits(value) {
  return String(value || '').replace(/\D/g, '');
}

function parseStatusList(text) {
  // VICIdial stores dial statuses as " NEW NA CALLBK -"; the UI uses "NEW-".
  return String(text || '').split(/[\s,|-]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
}

function httpError(status, message, details) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  if (details) err.details = details;
  return err;
}

module.exports = { toDate, secondsBetween, formatStamp, dayKey, localMinutes, startOfLocalDay, hhmmToMinutes, inWindow, newId, digits, parseStatusList, httpError };
