'use strict';
const { config, validate } = require('./config');
const { createApp } = require('./app');

async function main() {
  validate();
  const { app, close } = await createApp(config);
  const server = app.listen(config.port, config.host, () => {
    console.log(`[wave] listening on http://${config.host}:${config.port} (db=${config.db.client}, telephony=${config.telephony.driver}, dialer=${config.dialer.enabled ? 'on' : 'off'})`);
  });
  server.headersTimeout = 65000;
  server.requestTimeout = 120000;
  const shutdown = sig => {
    console.log(`[wave] ${sig} received, shutting down`);
    server.close(() => close().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch(err => {
  console.error('[wave] startup failed:', err.message);
  process.exit(1);
});
