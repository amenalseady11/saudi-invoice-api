'use strict';
// Entry point: reads settings from environment variables and starts the server.

const path = require('path');
const { createApp } = require('./app');

const config = {
  apiKey: process.env.API_KEY || '',
  dataFile: process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'invoices.json'),
  rateLimit: Number(process.env.RATE_LIMIT_PER_MINUTE || 120),
  corsOrigin: process.env.CORS_ORIGIN || '*',
  log: process.env.LOG === 'off' ? null : line => process.stdout.write(line + '\n')
};
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';

const server = createApp(config);
server.listen(port, host, () => {
  console.log(`saudi-invoice-api listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${port} (docs: /docs)`);
  if (!config.apiKey) console.log('API_KEY is not set: /v1 routes are open. Set API_KEY in production.');
});

function shutdown(signal) {
  console.log(`${signal} received, closing...`);
  server.close(async () => {
    await server.store.flush();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
