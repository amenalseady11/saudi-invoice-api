'use strict';
// The HTTP application: routes, auth, rate limiting, CORS and logging.

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { HttpError, readJson, send, sendError, Router } = require('./http');
const { InvoiceStore } = require('./store');
const invoices = require('./invoices');
const Zatca = require('./lib/zatca');
const V = require('./lib/saudi-validators');
const { tafqeet, tafqeetEn, currencies } = require('./lib/tafqeet');
const qrcode = require('./lib/qrcode');

const ROOT = path.join(__dirname, '..');
const pkg = require('../package.json');

function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
}

/** Fixed-window rate limit per client IP. */
function rateLimiter(perMinute) {
  const hits = new Map();
  return ip => {
    if (!perMinute) return null;
    const now = Date.now();
    let h = hits.get(ip);
    if (!h || now >= h.reset) { h = { count: 0, reset: now + 60000 }; hits.set(ip, h); }
    h.count++;
    if (hits.size > 10000) for (const [k, v] of hits) if (now >= v.reset) hits.delete(k);
    return { limit: perMinute, remaining: Math.max(0, perMinute - h.count), reset: h.reset, blocked: h.count > perMinute };
  };
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * @param {object} [config]
 *   apiKey: require this value in the x-api-key header for /v1 routes (off when empty)
 *   dataFile: JSON file for invoices, or ':memory:'
 *   rateLimit: requests per minute per IP (0 = off)
 *   corsOrigin: value for Access-Control-Allow-Origin
 *   bodyLimit: max JSON body size in bytes
 *   log: function(line) for access logs, or null
 */
function createApp(config) {
  const cfg = Object.assign({ apiKey: '', dataFile: ':memory:', rateLimit: 120, corsOrigin: '*', bodyLimit: 1024 * 1024, log: null }, config);
  const store = new InvoiceStore(cfg.dataFile);
  const limit = rateLimiter(cfg.rateLimit);
  const router = new Router();
  const docsHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const openapi = fs.readFileSync(path.join(ROOT, 'openapi.json'), 'utf8');

  const json = (status, body) => (req, res) => send(res, status, body);
  const body = req => readJson(req, cfg.bodyLimit);

  // ---- public
  router.add('GET', '/', (req, res) => send(res, 302, '', { location: '/docs' }));
  router.add('GET', '/health', json(200, { status: 'ok', version: pkg.version }));
  router.add('GET', '/docs', (req, res) => send(res, 200, docsHtml, { 'content-type': 'text/html; charset=utf-8' }));
  router.add('GET', '/openapi.json', (req, res) => send(res, 200, openapi, { 'content-type': 'application/json; charset=utf-8' }));

  // ---- invoices
  router.add('POST', '/v1/invoices/calculate', async (req, res) => send(res, 200, invoices.calculate(await body(req))));
  router.add('POST', '/v1/invoices', async (req, res) => {
    const record = await store.create(invoices.build(await body(req)));
    send(res, 201, record, { location: '/v1/invoices/' + record.id });
  });
  router.add('GET', '/v1/invoices', (req, res, ctx) => {
    const lim = Math.min(Math.max(parseInt(ctx.query.get('limit') || '20', 10) || 20, 1), 100);
    const off = Math.max(parseInt(ctx.query.get('offset') || '0', 10) || 0, 0);
    send(res, 200, store.list({ limit: lim, offset: off, q: ctx.query.get('q') || undefined }));
  });
  const findInvoice = id => {
    const inv = store.get(id);
    if (!inv) throw new HttpError(404, 'NOT_FOUND', 'No invoice with that id or number.');
    return inv;
  };
  router.add('GET', '/v1/invoices/:id', (req, res, ctx) => send(res, 200, findInvoice(ctx.params.id)));
  router.add('GET', '/v1/invoices/:id/qr.svg', (req, res, ctx) =>
    send(res, 200, qrSvg(findInvoice(ctx.params.id).zatcaQr), { 'content-type': 'image/svg+xml' }));
  router.add('DELETE', '/v1/invoices/:id', async (req, res, ctx) => {
    if (!(await store.remove(ctx.params.id))) throw new HttpError(404, 'NOT_FOUND', 'No invoice with that id or number.');
    send(res, 204);
  });

  // ---- ZATCA QR
  router.add('POST', '/v1/zatca/qr', async (req, res, ctx) => {
    const b = await body(req);
    let base64;
    try { base64 = Zatca.encodeQr(b || {}); } catch (e) {
      throw new HttpError(422, e.message.split(':')[0], Zatca.message(e.message, 'en'));
    }
    if (ctx.query.get('format') === 'svg') return send(res, 200, qrSvg(base64), { 'content-type': 'image/svg+xml' });
    send(res, 200, { base64, fields: Zatca.decodeQr(base64) });
  });
  router.add('POST', '/v1/zatca/qr/decode', async (req, res) => {
    const b = await body(req);
    if (!b || typeof b.base64 !== 'string') throw new HttpError(422, 'VALIDATION_FAILED', 'Send { "base64": "..." }.', [{ field: 'base64', message: 'Required text.' }]);
    let fields;
    try { fields = Zatca.decodeQr(b.base64); } catch (e) {
      throw new HttpError(422, e.message.split(':')[0], Zatca.message(e.message, 'en'));
    }
    const issues = Zatca.checkQr(fields);
    send(res, 200, { fields, issues: issues.map(i => Object.assign(i, { message: Zatca.message(i.code, 'en') })) });
  });

  // ---- validators
  const validators = { iban: V.validateIban, 'national-id': V.validateNationalId, vat: V.validateVatNumber, mobile: V.validateMobile };
  router.add('GET', '/v1/validate/:kind/:value', (req, res, ctx) => {
    const fn = validators[ctx.params.kind];
    if (!fn) throw new HttpError(404, 'NOT_FOUND', 'Use one of: ' + Object.keys(validators).join(', ') + '.');
    const r = fn(ctx.params.value);
    if (!r.valid) r.message = V.MESSAGES.en[r.error];
    send(res, 200, r);
  });

  // ---- tafqeet
  router.add('GET', '/v1/tafqeet', (req, res, ctx) => {
    const amount = ctx.query.get('amount');
    const currency = (ctx.query.get('currency') || 'SAR').toUpperCase();
    if (!amount) throw new HttpError(422, 'VALIDATION_FAILED', 'Add ?amount=, for example ?amount=1250.75', [{ field: 'amount', message: 'Required.' }]);
    if (!currencies.includes(currency)) throw new HttpError(422, 'VALIDATION_FAILED', 'Unsupported currency.', [{ field: 'currency', message: 'One of ' + currencies.join(', ') }]);
    try {
      send(res, 200, { amount, currency, ar: tafqeet(amount, { currency }), en: tafqeetEn(amount, { currency }) });
    } catch (e) {
      throw new HttpError(422, 'VALIDATION_FAILED', 'The amount must be a non-negative number.', [{ field: 'amount', message: e.message }]);
    }
  });

  async function handle(req, res) {
    const started = process.hrtime.bigint();
    const requestId = String(req.headers['x-request-id'] || crypto.randomUUID()).slice(0, 100);
    res.setHeader('x-request-id', requestId);
    res.setHeader('access-control-allow-origin', cfg.corsOrigin);
    res.setHeader('access-control-expose-headers', 'x-request-id, location, ratelimit-limit, ratelimit-remaining, ratelimit-reset');
    res.setHeader('x-content-type-options', 'nosniff');
    const url = new URL(req.url, 'http://localhost');
    try {
      if (req.method === 'OPTIONS') {
        return send(res, 204, undefined, {
          'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
          'access-control-allow-headers': 'content-type, x-api-key, x-request-id',
          'access-control-max-age': '600'
        });
      }
      if (url.pathname.startsWith('/v1/')) {
        const rl = limit(req.socket.remoteAddress || 'unknown');
        if (rl) {
          res.setHeader('ratelimit-limit', rl.limit);
          res.setHeader('ratelimit-remaining', rl.remaining);
          res.setHeader('ratelimit-reset', Math.ceil((rl.reset - Date.now()) / 1000));
          if (rl.blocked) {
            const e = new HttpError(429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');
            e.headers = { 'retry-after': String(Math.ceil((rl.reset - Date.now()) / 1000)) };
            throw e;
          }
        }
        if (cfg.apiKey && !safeEqual(req.headers['x-api-key'] || '', cfg.apiKey)) {
          throw new HttpError(401, 'UNAUTHORIZED', 'Send a valid API key in the x-api-key header.');
        }
      }
      const m = router.match(req.method, url.pathname);
      if (!m) throw new HttpError(404, 'NOT_FOUND', 'No such endpoint. See /docs.');
      if (m.methodNotAllowed) throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'This endpoint does not accept ' + req.method + '.');
      await m.handler(req, res, { params: m.params, query: url.searchParams });
    } catch (err) {
      if (!err.status && cfg.log) cfg.log(JSON.stringify({ level: 'error', requestId, error: err.stack }));
      sendError(res, err);
    } finally {
      if (cfg.log) {
        const ms = Number(process.hrtime.bigint() - started) / 1e6;
        cfg.log(JSON.stringify({ time: new Date().toISOString(), requestId, method: req.method, path: url.pathname, status: res.statusCode, ms: Math.round(ms * 10) / 10 }));
      }
    }
  }

  const server = http.createServer((req, res) => { handle(req, res); });
  server.store = store;
  return server;
}

module.exports = { createApp };
