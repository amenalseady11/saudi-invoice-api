'use strict';
// Invoice input checks and the invoice "domain" logic: totals, QR, amount in words.

const { HttpError } = require('./http');
const Zatca = require('./lib/zatca');
const V = require('./lib/saudi-validators');
const { tafqeet, tafqeetEn } = require('./lib/tafqeet');

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isStr = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= (max || 200);

/** Check the "lines" array; returns a list of { field, message } problems. */
function checkLines(lines, problems) {
  if (!Array.isArray(lines) || lines.length === 0) {
    problems.push({ field: 'lines', message: 'Add at least one line.' });
    return;
  }
  if (lines.length > 500) problems.push({ field: 'lines', message: 'At most 500 lines.' });
  lines.slice(0, 500).forEach((l, i) => {
    const f = `lines[${i}]`;
    if (!l || typeof l !== 'object') { problems.push({ field: f, message: 'Must be an object.' }); return; }
    if (!isStr(l.name)) problems.push({ field: f + '.name', message: 'Required text, up to 200 characters.' });
    if (!isNum(l.quantity) || l.quantity <= 0) problems.push({ field: f + '.quantity', message: 'Must be a number above 0.' });
    if (!isNum(l.unitPrice) || l.unitPrice < 0) problems.push({ field: f + '.unitPrice', message: 'Must be a number, 0 or more.' });
    if (l.discount !== undefined && (!isNum(l.discount) || l.discount < 0)) problems.push({ field: f + '.discount', message: 'Must be a number, 0 or more.' });
    if (l.vatRate !== undefined && (!isNum(l.vatRate) || l.vatRate < 0 || l.vatRate > 1)) problems.push({ field: f + '.vatRate', message: 'Must be a fraction between 0 and 1, for example 0.15.' });
  });
}

function fail(problems) {
  if (problems.length) throw new HttpError(422, 'VALIDATION_FAILED', 'Some fields are missing or invalid.', problems);
}

/** Validate a calculate request and return the totals. */
function calculate(body) {
  const problems = [];
  if (!body || typeof body !== 'object') fail([{ field: 'body', message: 'Must be a JSON object.' }]);
  checkLines(body.lines, problems);
  if (body.pricesIncludeVat !== undefined && typeof body.pricesIncludeVat !== 'boolean') problems.push({ field: 'pricesIncludeVat', message: 'Must be true or false.' });
  fail(problems);
  let totals;
  try {
    totals = Zatca.calculate(body.lines, { pricesIncludeVat: !!body.pricesIncludeVat });
  } catch (e) {
    const [code, idx] = e.message.split(':');
    fail([{ field: `lines[${idx}]`, message: Zatca.message(code, 'en') }]);
  }
  return Object.assign(totals, {
    currency: 'SAR',
    amountInWords: { ar: tafqeet(totals.total), en: tafqeetEn(totals.total) }
  });
}

/** Validate a create-invoice request and build the stored invoice (without id/number). */
function build(body) {
  const problems = [];
  if (!body || typeof body !== 'object') fail([{ field: 'body', message: 'Must be a JSON object.' }]);
  const s = body.seller || {};
  if (!isStr(s.name)) problems.push({ field: 'seller.name', message: 'Required text, up to 200 characters.' });
  const vat = V.validateVatNumber(s.vatNumber);
  if (!vat.valid) problems.push({ field: 'seller.vatNumber', message: V.MESSAGES.en[vat.error] + ' It must be 15 digits starting and ending with 3.' });
  if (body.buyer !== undefined) {
    const b = body.buyer;
    if (!b || typeof b !== 'object' || !isStr(b.name)) problems.push({ field: 'buyer.name', message: 'Required when buyer is given.' });
    else if (b.vatNumber !== undefined && !V.validateVatNumber(b.vatNumber).valid) problems.push({ field: 'buyer.vatNumber', message: 'Must be 15 digits starting and ending with 3.' });
  }
  let issuedAt = new Date();
  if (body.issuedAt !== undefined) {
    issuedAt = new Date(body.issuedAt);
    if (typeof body.issuedAt !== 'string' || isNaN(issuedAt)) problems.push({ field: 'issuedAt', message: 'Must be an ISO 8601 date-time, for example 2026-12-14T10:30:00+03:00.' });
  }
  checkLines(body.lines, problems);
  fail(problems);

  const totals = calculate({ lines: body.lines, pricesIncludeVat: body.pricesIncludeVat });
  const seller = { name: s.name.trim(), vatNumber: vat.vat };
  if (isStr(s.crNumber, 50)) seller.crNumber = s.crNumber.trim();
  if (isStr(s.address, 300)) seller.address = s.address.trim();
  const timestamp = Zatca.isoTimestamp(issuedAt);
  return {
    type: 'simplified',
    issuedAt: timestamp,
    seller,
    buyer: body.buyer ? { name: body.buyer.name.trim(), vatNumber: body.buyer.vatNumber } : undefined,
    pricesIncludeVat: !!body.pricesIncludeVat,
    totals,
    zatcaQr: Zatca.encodeQr({ sellerName: seller.name, vatNumber: seller.vatNumber, timestamp, total: totals.total, vatTotal: totals.vatTotal })
  };
}

module.exports = { calculate, build };
