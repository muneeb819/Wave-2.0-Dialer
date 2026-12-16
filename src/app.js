'use strict';
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { rateLimit } = require('express-rate-limit');
const { createKnex } = require('./db/knex');
const { ensureDefaults } = require('./db/defaults');
const { Sessions, authMiddleware, csrfGuard } = require('./auth/sessions');
const { ResourceService } = require('./resources/service');
const { LeadService } = require('./resources/leads');
const { Reports } = require('./reports/reports');
const { DialerEngine } = require('./dialer/engine');
const { SimDriver } = require('./telephony/sim');
const { AsteriskDriver } = require('./telephony/asterisk');
const { Bus } = require('./realtime/bus');
const { buildApi } = require('./routes/api');

async function createApp(config, { knex, driver, logger = console, startEngine = true, timers = true } = {}) {
  knex = knex || createKnex(config.db);
  await knex.migrate.latest();
  await ensureDefaults(knex, { serverId: config.telephony.serverId });

  const bus = new Bus();
  const audit = async (actor, section, action, recordId, details) => {
    await knex('admin_log').insert({ event_time: new Date(), user: actor?.user || '', ip: actor?.ip || '', section, action, record_id: String(recordId || '').slice(0, 100), details: String(details || '').slice(0, 2000) });
  };
  driver = driver || (config.telephony.driver === 'asterisk' ? new AsteriskDriver(config.telephony, logger) : new SimDriver(config.telephony.sim, logger));
  const engine = new DialerEngine({ knex, driver, bus, config, logger });
  const sessions = new Sessions(knex, config);
  const service = new ResourceService(knex, { audit, bus });
  const leads = new LeadService(knex, { timezone: config.timezone, audit });
  const reports = new Reports(knex, { timezone: config.timezone });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  const sipWss = process.env.SIP_WSS ? new URL(process.env.SIP_WSS) : null;
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        connectSrc: ["'self'", ...(sipWss ? [sipWss.origin] : [])],
        mediaSrc: ["'self'", 'blob:'],
        imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        frameAncestors: ["'none'"]
      }
    },
    crossOriginEmbedderPolicy: false
  }));
  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());

  app.get('/healthz', async (req, res) => {
    try {
      await knex.raw('select 1 as ok');
      res.json({ ok: true, telephony: driver.status(), dialer: Boolean(engine.timer) });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  // A whole call-center floor often shares one public IP (NAT), so the per-IP ceiling is high
  // and the real per-person limit is applied per signed-in user after authentication.
  const limits = config.rateLimit || {};
  const ipLimiter = rateLimit({ windowMs: 60 * 1000, limit: limits.ipPerMinute || 20000, standardHeaders: 'draft-8', legacyHeaders: false });
  const userLimiter = rateLimit({
    windowMs: 60 * 1000, limit: limits.userPerMinute || 600, standardHeaders: 'draft-8', legacyHeaders: false,
    skip: req => !req.user, keyGenerator: req => 'u:' + req.user.user
  });
  app.use('/api/v1', ipLimiter, (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, csrfGuard(config), authMiddleware(sessions, config), userLimiter,
    buildApi({ knex, config, sessions, service, leads, engine, reports, bus, audit }));

  app.use(express.static(path.join(__dirname, '..', 'public'), { dotfiles: 'deny', index: 'index.html', maxAge: config.env === 'production' ? '1h' : 0 }));

  // JSON errors for the API; never leak internals.
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    let status = Number(err.status || err.statusCode) || 500;
    if (err.code === 'LIMIT_FILE_SIZE') status = 413;
    if (err.type === 'entity.parse.failed') status = 400;
    if (status >= 500) logger.error?.('[http]', req.method, req.path, err);
    const message = status >= 500 ? 'Server error. The details are in the server log.' : (err.expose || status < 500 ? err.message : 'Request failed');
    if (req.path.startsWith('/api/')) return res.status(status).json({ error: message, details: err.details });
    res.status(status).type('text').send(message);
  });

  if (startEngine) await engine.start({ timers: timers && config.dialer.enabled });

  async function close() {
    engine.stop();
    bus.closeAll();
    await knex.destroy();
  }

  return { app, knex, engine, bus, driver, close, sessions, service, leads, reports };
}

module.exports = { createApp };
