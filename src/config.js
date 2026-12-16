'use strict';
// Central configuration, read once from the environment.
// Every value has a safe default for local development; production values
// are validated in validate() so a misconfigured server refuses to start.

const env = process.env;

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|y|on)$/i.test(String(value));
}

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

const config = {
  env: env.NODE_ENV || 'development',
  port: int(env.PORT, 3000),
  host: env.HOST || '127.0.0.1',
  publicOrigin: env.PUBLIC_ORIGIN || '',
  trustProxy: env.TRUST_PROXY || 'loopback',
  timezone: env.DIALER_TIMEZONE || 'UTC',

  db: {
    client: (env.DB_CLIENT || 'sqlite').toLowerCase(), // mysql | mssql | sqlite
    host: env.DB_HOST || '127.0.0.1',
    port: int(env.DB_PORT, undefined),
    user: env.DB_USER || '',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'wavedialer',
    filename: env.DB_FILE || './data/wavedialer.sqlite',
    ssl: bool(env.DB_SSL, false),
    // SQL Server only: accept a self-signed server certificate (encryption stays on).
    trustServerCert: bool(env.DB_TRUST_SERVER_CERT, false),
    poolMax: int(env.DB_POOL_MAX, 10)
  },

  rateLimit: {
    ipPerMinute: int(env.RATE_LIMIT_IP_PER_MIN, 20000),
    userPerMinute: int(env.RATE_LIMIT_USER_PER_MIN, 600)
  },

  session: {
    ttlHours: int(env.SESSION_TTL_HOURS, 12),
    cookieName: env.SESSION_COOKIE || 'wave_sid',
    secureCookie: bool(env.SESSION_SECURE_COOKIE, (env.NODE_ENV || '') === 'production')
  },

  auth: {
    maxFailedLogins: int(env.AUTH_MAX_FAILED, 8),
    lockMinutes: int(env.AUTH_LOCK_MINUTES, 15)
  },

  telephony: {
    driver: (env.TELEPHONY_DRIVER || 'sim').toLowerCase(), // asterisk | sim
    ami: {
      host: env.AMI_HOST || '127.0.0.1',
      port: int(env.AMI_PORT, 5038),
      username: env.AMI_USER || '',
      secret: env.AMI_SECRET || '',
      reconnectMs: int(env.AMI_RECONNECT_MS, 3000)
    },
    serverId: env.DIALER_SERVER_ID || 'wave1',
    recordingDir: env.RECORDING_DIR || '/var/spool/asterisk/monitor/wave',
    recordingUrlBase: env.RECORDING_URL_BASE || '',
    sim: {
      answerRate: Number(env.SIM_ANSWER_RATE || 0.6),
      machineRate: Number(env.SIM_MACHINE_RATE || 0.15),
      busyRate: Number(env.SIM_BUSY_RATE || 0.1),
      ringMinMs: int(env.SIM_RING_MIN_MS, 1500),
      ringMaxMs: int(env.SIM_RING_MAX_MS, 6000),
      talkMinSec: int(env.SIM_TALK_MIN_SEC, 0), // 0 = customer never hangs up on their own
      talkMaxSec: int(env.SIM_TALK_MAX_SEC, 0),
      autoEvents: bool(env.SIM_AUTO_EVENTS, true)
    }
  },

  dialer: {
    enabled: bool(env.DIALER_ENABLED, true),
    tickMs: int(env.DIALER_TICK_MS, 1000),
    hopperEverySec: int(env.HOPPER_EVERY_SEC, 15),
    adaptEverySec: int(env.ADAPT_EVERY_SEC, 15),
    staleCallSec: int(env.STALE_CALL_SEC, 180)
  },

  uploads: {
    maxLeadFileMb: int(env.MAX_LEAD_FILE_MB, 50)
  }
};

function validate() {
  const problems = [];
  if (!['mysql', 'mssql', 'sqlite'].includes(config.db.client)) problems.push('DB_CLIENT must be mysql, mssql or sqlite');
  if (!['asterisk', 'sim'].includes(config.telephony.driver)) problems.push('TELEPHONY_DRIVER must be asterisk or sim');
  if (config.env === 'production') {
    if (!/^https:\/\//.test(config.publicOrigin)) problems.push('PUBLIC_ORIGIN must be an https:// URL in production');
    if (config.db.client === 'sqlite') problems.push('Use DB_CLIENT=mysql or mssql in production');
    if (config.db.client !== 'sqlite' && (!config.db.user || !config.db.password)) problems.push('DB_USER and DB_PASSWORD are required');
    if (config.telephony.driver === 'asterisk' && (!config.telephony.ami.username || !config.telephony.ami.secret)) problems.push('AMI_USER and AMI_SECRET are required with TELEPHONY_DRIVER=asterisk');
    if (/change[-_ ]?me/i.test(config.telephony.ami.secret || '') || (config.telephony.ami.secret && config.telephony.ami.secret.length < 16)) problems.push('AMI_SECRET must be a long random value (16+ characters), not the example placeholder');
    if (/change[-_ ]?me/i.test(config.db.password || '')) problems.push('DB_PASSWORD is still the example placeholder');
    if (!config.session.secureCookie) problems.push('SESSION_SECURE_COOKIE must be true in production (the app is served over HTTPS)');
  }
  try { new Intl.DateTimeFormat('en-US', { timeZone: config.timezone }); } catch { problems.push('DIALER_TIMEZONE is not a valid IANA zone'); }
  if (problems.length) throw new Error('Configuration error:\n - ' + problems.join('\n - '));
  return config;
}

module.exports = { config, validate };
