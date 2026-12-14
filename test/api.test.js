// Run with: node --test   (Node 20+)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');

async function start(config) {
  const server = createApp(config);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, body, headers) => {
    const res = await fetch(base + url, {
      method,
      headers: Object.assign(body !== undefined ? { 'content-type': 'application/json' } : {}, headers),
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { status: res.status, headers: res.headers, json, text };
  };
  return { server, call, close: () => new Promise(r => server.close(r)) };
}

const SELLER = { name: 'Sample Trading Est.', vatNumber: '310122393500003' };
const LINES = [{ name: 'Website design', quantity: 1, unitPrice: 2500 }, { name: 'Annual hosting', quantity: 1, unitPrice: 600, discount: 100 }];

test('health, docs and spec', async () => {
  const app = await start();
  try {
    const h = await app.call('GET', '/health');
    assert.strictEqual(h.status, 200);
    assert.strictEqual(h.json.status, 'ok');
    assert.ok(h.headers.get('x-request-id'));
    const docs = await app.call('GET', '/docs');
    assert.match(docs.headers.get('content-type'), /text\/html/);
    const spec = await app.call('GET', '/openapi.json');
    assert.strictEqual(spec.json.openapi, '3.1.0');
  } finally { await app.close(); }
});

test('every path in openapi.json is served', async () => {
  const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'openapi.json'), 'utf8'));
  const app = await start();
  try {
    for (const p of Object.keys(spec.paths)) {
      const url = p.replace('{id}', 'missing').replace('{kind}', 'vat').replace('{value}', '1');
      const methods = Object.keys(spec.paths[p]).filter(m => ['get', 'post', 'delete'].includes(m));
      for (const m of methods) {
        const r = await app.call(m.toUpperCase(), url, m === 'post' ? {} : undefined);
        assert.notStrictEqual(r.status, 405, `${m} ${p}`);
        assert.ok(r.status !== 404 || /missing/.test(url), `${m} ${p} gave 404`);
      }
    }
  } finally { await app.close(); }
});

test('calculate totals and amount in words', async () => {
  const app = await start();
  try {
    const r = await app.call('POST', '/v1/invoices/calculate', { lines: LINES });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.taxable, 3000);
    assert.strictEqual(r.json.vatTotal, 450);
    assert.strictEqual(r.json.total, 3450);
    assert.strictEqual(r.json.amountInWords.ar, 'فقط ثلاثة آلاف وأربعمائة وخمسون ريالاً سعودياً لا غير');
    const inc = await app.call('POST', '/v1/invoices/calculate', { lines: [{ name: 'Shirt', quantity: 2, unitPrice: 57.5 }], pricesIncludeVat: true });
    assert.strictEqual(inc.json.total, 115);
    assert.strictEqual(inc.json.vatTotal, 15);
  } finally { await app.close(); }
});

test('input errors have one shape', async () => {
  const app = await start();
  try {
    const bad = await app.call('POST', '/v1/invoices/calculate', { lines: [{ name: '', quantity: -1, unitPrice: 'x' }] });
    assert.strictEqual(bad.status, 422);
    assert.strictEqual(bad.json.error.code, 'VALIDATION_FAILED');
    assert.deepStrictEqual(bad.json.error.details.map(d => d.field), ['lines[0].name', 'lines[0].quantity', 'lines[0].unitPrice']);
    const disc = await app.call('POST', '/v1/invoices/calculate', { lines: [{ name: 'a', quantity: 1, unitPrice: 5, discount: 9 }] });
    assert.strictEqual(disc.status, 422);
    assert.strictEqual(disc.json.error.details[0].field, 'lines[0]');
    assert.strictEqual((await app.call('POST', '/v1/invoices/calculate', '{oops')).json.error.code, 'INVALID_JSON');
    assert.strictEqual((await app.call('POST', '/v1/invoices/calculate', 'x', { 'content-type': 'text/plain' })).status, 415);
    assert.strictEqual((await app.call('GET', '/nope')).status, 404);
    assert.strictEqual((await app.call('DELETE', '/health')).status, 405);
  } finally { await app.close(); }
});

test('create, read, list, QR and delete an invoice', async () => {
  const app = await start();
  try {
    const c = await app.call('POST', '/v1/invoices', { seller: SELLER, buyer: { name: 'Customer Co.' }, issuedAt: '2026-12-14T10:30:00+03:00', lines: LINES });
    assert.strictEqual(c.status, 201);
    assert.strictEqual(c.json.number, 'INV-000001');
    assert.strictEqual(c.json.issuedAt, '2026-12-14T07:30:00Z');
    assert.strictEqual(c.headers.get('location'), '/v1/invoices/' + c.json.id);

    const decoded = await app.call('POST', '/v1/zatca/qr/decode', { base64: c.json.zatcaQr });
    assert.deepStrictEqual(decoded.json.fields, { extra: {}, sellerName: SELLER.name, vatNumber: SELLER.vatNumber, timestamp: '2026-12-14T07:30:00Z', total: '3450.00', vatTotal: '450.00' });
    assert.deepStrictEqual(decoded.json.issues, []);

    const byNumber = await app.call('GET', '/v1/invoices/INV-000001');
    assert.strictEqual(byNumber.json.id, c.json.id);
    await app.call('POST', '/v1/invoices', { seller: SELLER, buyer: { name: 'Other Buyer' }, lines: LINES });
    const list = await app.call('GET', '/v1/invoices?limit=1');
    assert.strictEqual(list.json.total, 2);
    assert.strictEqual(list.json.items[0].number, 'INV-000002');
    assert.strictEqual((await app.call('GET', '/v1/invoices?q=customer')).json.total, 1);

    const svg = await app.call('GET', `/v1/invoices/${c.json.id}/qr.svg`);
    assert.match(svg.headers.get('content-type'), /image\/svg\+xml/);
    assert.match(svg.text, /^<svg/);

    assert.strictEqual((await app.call('DELETE', '/v1/invoices/' + c.json.id)).status, 204);
    assert.strictEqual((await app.call('GET', '/v1/invoices/' + c.json.id)).status, 404);
    assert.strictEqual((await app.call('DELETE', '/v1/invoices/' + c.json.id)).status, 404);
  } finally { await app.close(); }
});

test('invoice validation names each bad field', async () => {
  const app = await start();
  try {
    const r = await app.call('POST', '/v1/invoices', { seller: { name: '', vatNumber: '123' }, issuedAt: 'yesterday', lines: [] });
    assert.strictEqual(r.status, 422);
    assert.deepStrictEqual(r.json.error.details.map(d => d.field), ['seller.name', 'seller.vatNumber', 'issuedAt', 'lines']);
  } finally { await app.close(); }
});

test('ZATCA QR endpoint matches the published example', async () => {
  const app = await start();
  try {
    const r = await app.call('POST', '/v1/zatca/qr', { sellerName: 'Bobs Records', vatNumber: '310122393500003', timestamp: '2022-04-25T15:30:00Z', total: 1000, vatTotal: 150 });
    assert.strictEqual(r.json.base64, 'AQxCb2JzIFJlY29yZHMCDzMxMDEyMjM5MzUwMDAwMwMUMjAyMi0wNC0yNVQxNTozMDowMFoEBzEwMDAuMDAFBjE1MC4wMA==');
    const svg = await app.call('POST', '/v1/zatca/qr?format=svg', { sellerName: 'X', vatNumber: '310122393500003', total: 115, vatTotal: 15 });
    assert.match(svg.text, /^<svg/);
    const bad = await app.call('POST', '/v1/zatca/qr', { sellerName: 'X', vatNumber: '1', total: 1, vatTotal: 0 });
    assert.strictEqual(bad.json.error.code, 'INVALID_VAT_NUMBER');
    assert.strictEqual((await app.call('POST', '/v1/zatca/qr/decode', { base64: '!!' })).json.error.code, 'INVALID_BASE64');
  } finally { await app.close(); }
});

test('validators and tafqeet', async () => {
  const app = await start();
  try {
    const iban = await app.call('GET', '/v1/validate/iban/' + encodeURIComponent('SA03 8000 0000 6080 1016 7519'));
    assert.strictEqual(iban.json.valid, true);
    assert.strictEqual(iban.json.bank.en, 'Al Rajhi Bank');
    const badIban = await app.call('GET', '/v1/validate/iban/SA0380000000608010167518');
    assert.strictEqual(badIban.json.error, 'CHECKSUM');
    assert.ok(badIban.json.message);
    assert.strictEqual((await app.call('GET', '/v1/validate/mobile/0501234567')).json.e164, '+966501234567');
    assert.strictEqual((await app.call('GET', '/v1/validate/passport/1')).status, 404);
    const w = await app.call('GET', '/v1/tafqeet?amount=1235.5');
    assert.strictEqual(w.json.ar, 'فقط ألف ومائتان وخمسة وثلاثون ريالاً سعودياً وخمسون هللة لا غير');
    assert.strictEqual(w.json.en, 'One thousand two hundred thirty-five Saudi Riyals and fifty Halalas only');
    assert.strictEqual((await app.call('GET', '/v1/tafqeet?amount=5&currency=kwd')).json.currency, 'KWD');
    assert.strictEqual((await app.call('GET', '/v1/tafqeet?amount=-1')).status, 422);
    assert.strictEqual((await app.call('GET', '/v1/tafqeet')).status, 422);
  } finally { await app.close(); }
});

test('API key, CORS preflight and rate limit', async () => {
  const app = await start({ apiKey: 'secret-key', rateLimit: 3 });
  try {
    assert.strictEqual((await app.call('GET', '/health')).status, 200); // public
    const no = await app.call('GET', '/v1/tafqeet?amount=1');
    assert.strictEqual(no.status, 401);
    assert.strictEqual(no.json.error.code, 'UNAUTHORIZED');
    const yes = await app.call('GET', '/v1/tafqeet?amount=1', undefined, { 'x-api-key': 'secret-key' });
    assert.strictEqual(yes.status, 200);
    assert.strictEqual(yes.headers.get('access-control-allow-origin'), '*');
    assert.ok(yes.headers.get('ratelimit-remaining'));
    const pre = await app.call('OPTIONS', '/v1/invoices');
    assert.strictEqual(pre.status, 204);
    assert.match(pre.headers.get('access-control-allow-headers'), /x-api-key/);
    await app.call('GET', '/v1/tafqeet?amount=1', undefined, { 'x-api-key': 'secret-key' });
    const limited = await app.call('GET', '/v1/tafqeet?amount=1', undefined, { 'x-api-key': 'secret-key' });
    assert.strictEqual(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
  } finally { await app.close(); }
});

test('body size limit', async () => {
  const app = await start({ bodyLimit: 100 });
  try {
    const r = await app.call('POST', '/v1/invoices/calculate', { lines: [{ name: 'x'.repeat(200), quantity: 1, unitPrice: 1 }] });
    assert.strictEqual(r.status, 413);
  } finally { await app.close(); }
});

test('invoices persist to the JSON file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-'));
  const file = path.join(dir, 'invoices.json');
  try {
    let app = await start({ dataFile: file });
    await app.call('POST', '/v1/invoices', { seller: SELLER, lines: LINES });
    await app.server.store.flush();
    await app.close();
    app = await start({ dataFile: file });
    const again = await app.call('POST', '/v1/invoices', { seller: SELLER, lines: LINES });
    assert.strictEqual(again.json.number, 'INV-000002');
    assert.strictEqual((await app.call('GET', '/v1/invoices')).json.total, 2);
    await app.server.store.flush();
    await app.close();
    assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).invoices.length, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
