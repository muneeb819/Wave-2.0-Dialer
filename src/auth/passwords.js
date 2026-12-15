'use strict';
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

// scrypt$N$r$p$salt$hash  (N=2^15 keeps login fast but expensive to brute force)
const N = 32768, R = 8, P = 1, KEYLEN = 32;
const MAXMEM = 64 * 1024 * 1024;

async function hashPassword(password) {
  validatePassword(password);
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

const DUMMY = 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

async function verifyPassword(password, stored) {
  // Always run scrypt (against a dummy hash when the user is unknown) so the
  // response time does not reveal whether an account exists.
  const parts = String(stored || '').split('$');
  const valid = parts.length === 6 && parts[0] === 'scrypt';
  const [, n, r, p, salt, hash] = valid ? parts : DUMMY.split('$');
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(String(password || ''), Buffer.from(salt, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: MAXMEM });
  return crypto.timingSafeEqual(key, expected) && valid;
}

function validatePassword(password) {
  const pw = String(password || '');
  if (pw.length < 8) {
    const err = new Error('Password must be at least 8 characters.');
    err.status = 400; err.expose = true;
    throw err;
  }
  if (pw.length > 200) {
    const err = new Error('Password is too long.');
    err.status = 400; err.expose = true;
    throw err;
  }
}

module.exports = { hashPassword, verifyPassword, validatePassword };
