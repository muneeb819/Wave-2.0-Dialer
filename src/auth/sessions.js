'use strict';
const crypto = require('node:crypto');
const { verifyPassword } = require('./passwords');
const { httpError, toDate } = require('../lib/util');

// Server-side sessions. The browser only holds a random token in an
// HttpOnly, SameSite=Strict cookie; the database stores its SHA-256.
class Sessions {
  constructor(knex, config) {
    this.knex = knex;
    this.cfg = config;
  }

  hash(token) { return crypto.createHash('sha256').update(token).digest('hex'); }

  async login(username, password, { ip = '', userAgent = '' } = {}) {
    const k = this.knex;
    const user = String(username || '').trim().slice(0, 20);
    const row = user ? await k('users').where('user', user).first() : null;
    const now = new Date();
    if (row && toDate(row.locked_until) && toDate(row.locked_until) > now) {
      await verifyPassword(password, row.pass_hash); // keep timing uniform
      throw httpError(429, 'Too many failed logins. Try again later.');
    }
    const ok = await verifyPassword(password, row ? row.pass_hash : null);
    if (!row || !ok || row.active !== 'Y') {
      if (row) {
        const failed = Number(row.failed_logins || 0) + 1;
        const lock = failed >= this.cfg.auth.maxFailedLogins ? new Date(now.getTime() + this.cfg.auth.lockMinutes * 60000) : null;
        await k('users').where('user', row.user).update({ failed_logins: lock ? 0 : failed, locked_until: lock });
      }
      throw httpError(401, 'Invalid username or password.');
    }
    await k('users').where('user', row.user).update({ failed_logins: 0, locked_until: null, last_login: now });
    const token = crypto.randomBytes(32).toString('base64url');
    await k('sessions').insert({
      token_hash: this.hash(token), user: row.user, created_at: now,
      expires_at: new Date(now.getTime() + this.cfg.session.ttlHours * 3600 * 1000), ip: ip.slice(0, 64), user_agent: String(userAgent).slice(0, 255)
    });
    await k('user_log').insert({ user: row.user, event: 'WEB_LOGIN', user_group: row.user_group, event_time: now, ip: ip.slice(0, 64) });
    // opportunistic cleanup
    await k('sessions').where('expires_at', '<', now).delete();
    return { token, user: publicUser(row) };
  }

  async resolve(token) {
    if (!token || typeof token !== 'string' || token.length > 100) return null;
    const k = this.knex;
    const s = await k('sessions').where('token_hash', this.hash(token)).first();
    if (!s || toDate(s.expires_at) < new Date()) return null;
    const row = await k('users').where({ user: s.user, active: 'Y' }).first();
    if (!row) return null;
    return publicUser(row);
  }

  async logout(token) {
    if (token) await this.knex('sessions').where('token_hash', this.hash(token)).delete();
  }
}

function publicUser(row) {
  return { user: row.user, name: row.full_name, level: Number(row.user_level), group: row.user_group, phone: row.phone_login || '' };
}

// ---- express middleware ---------------------------------------------------
function authMiddleware(sessions, config) {
  return async function auth(req, res, next) {
    try {
      req.user = await sessions.resolve(req.cookies?.[config.session.cookieName]);
      next();
    } catch (err) { next(err); }
  };
}

function requireLevel(min) {
  return (req, res, next) => {
    if (!req.user) return next(httpError(401, 'Please sign in.'));
    if (req.user.level < min) return next(httpError(403, 'Your user level does not allow this.'));
    next();
  };
}

// CSRF defence for cookie-authenticated APIs: state-changing requests must
// carry a custom header (which a cross-site form cannot send without CORS)
// and, when the browser sends one, an Origin that matches ours.
function csrfGuard(config) {
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.get('x-wave-csrf') !== '1') return next(httpError(403, 'Missing request header.'));
    const origin = req.get('origin');
    if (origin) {
      const expected = config.publicOrigin || `${req.protocol}://${req.get('host')}`;
      if (origin !== new URL(expected).origin) return next(httpError(403, 'Cross-origin request blocked.'));
    }
    next();
  };
}

module.exports = { Sessions, authMiddleware, requireLevel, csrfGuard, publicUser };
