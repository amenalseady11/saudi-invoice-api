/*!
 * zatca.js: ZATCA (Fatoora) e-invoice QR code helpers and VAT invoice math.
 * Builds and reads the TLV + Base64 QR payload used on Saudi simplified tax invoices.
 * MIT License, https://github.com/amenalseady11/zatca-qr-invoice
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Zatca = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // QR tags required on every e-invoice (phase 1 / generation phase).
  const TAGS = { sellerName: 1, vatNumber: 2, timestamp: 3, total: 4, vatTotal: 5 };
  const TAG_NAMES = { 1: 'sellerName', 2: 'vatNumber', 3: 'timestamp', 4: 'total', 5: 'vatTotal' };

  const utf8Encode = s => (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s) : Uint8Array.from(Buffer.from(s, 'utf8')));
  const utf8Decode = b => (typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: true }).decode(b) : Buffer.from(b).toString('utf8'));

  function toBase64(bytes) {
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function fromBase64(b64) {
    const clean = String(b64).replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean) || clean.length % 4 !== 0) throw new Error('INVALID_BASE64');
    if (typeof Buffer !== 'undefined') return Uint8Array.from(Buffer.from(clean, 'base64'));
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** Money as a string with 2 decimals ("1150.00"). */
  const money = n => (Math.round((Number(n) + Number.EPSILON) * 100) / 100).toFixed(2);
  const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

  /** ISO 8601 timestamp in UTC without milliseconds: 2026-12-14T10:30:00Z */
  function isoTimestamp(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (isNaN(d)) throw new Error('INVALID_DATE');
    return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  /**
   * Build the Base64 TLV string to put in the invoice QR code.
   * @param {{sellerName:string, vatNumber:string, timestamp:Date|string, total:number|string, vatTotal:number|string}} f
   */
  function encodeQr(f) {
    if (!f || !String(f.sellerName || '').trim()) throw new Error('SELLER_NAME_REQUIRED');
    if (!/^3\d{13}3$/.test(String(f.vatNumber || ''))) throw new Error('INVALID_VAT_NUMBER');
    const values = {
      sellerName: String(f.sellerName).trim(),
      vatNumber: String(f.vatNumber),
      timestamp: typeof f.timestamp === 'string' && /T/.test(f.timestamp) ? f.timestamp : isoTimestamp(f.timestamp || new Date()),
      total: money(f.total),
      vatTotal: money(f.vatTotal)
    };
    if (isNaN(Number(values.total)) || isNaN(Number(values.vatTotal))) throw new Error('INVALID_AMOUNT');
    const chunks = [];
    for (const key of Object.keys(TAGS)) {
      const bytes = utf8Encode(values[key]);
      if (bytes.length > 255) throw new Error('VALUE_TOO_LONG:' + key);
      chunks.push(TAGS[key], bytes.length, ...bytes);
    }
    return toBase64(Uint8Array.from(chunks));
  }

  /** Read a Base64 TLV QR payload back into its fields. Unknown tags are kept under `extra`. */
  function decodeQr(base64) {
    const bytes = fromBase64(base64);
    const out = { extra: {} };
    let i = 0;
    while (i < bytes.length) {
      if (i + 2 > bytes.length) throw new Error('TRUNCATED');
      const tag = bytes[i], len = bytes[i + 1];
      if (i + 2 + len > bytes.length) throw new Error('TRUNCATED');
      const raw = bytes.subarray(i + 2, i + 2 + len);
      let value;
      try { value = utf8Decode(raw); } catch (e) { value = toBase64(raw); }
      if (TAG_NAMES[tag]) out[TAG_NAMES[tag]] = value; else out.extra[tag] = value;
      i += 2 + len;
    }
    for (const k of Object.keys(TAGS)) if (out[k] === undefined) throw new Error('MISSING_TAG:' + k);
    return out;
  }

  /**
   * Check a decoded QR for common mistakes. Returns a list of { level, code } findings.
   * level is 'error' or 'warning'.
   */
  function checkQr(fields, vatRate) {
    const rate = vatRate == null ? 0.15 : vatRate;
    const issues = [];
    if (!/^3\d{13}3$/.test(fields.vatNumber)) issues.push({ level: 'error', code: 'VAT_NUMBER_FORMAT' });
    if (isNaN(Date.parse(fields.timestamp))) issues.push({ level: 'error', code: 'TIMESTAMP_FORMAT' });
    const total = Number(fields.total), vat = Number(fields.vatTotal);
    if (!/^\d+(\.\d{1,2})?$/.test(fields.total) || !/^\d+(\.\d{1,2})?$/.test(fields.vatTotal)) issues.push({ level: 'error', code: 'AMOUNT_FORMAT' });
    else if (vat > total) issues.push({ level: 'error', code: 'VAT_GREATER_THAN_TOTAL' });
    else if (total > 0) {
      // VAT inside a VAT-inclusive total at the standard rate, allowing rounding per line.
      const expected = total - total / (1 + rate);
      if (vat > 0 && Math.abs(expected - vat) > Math.max(0.05, total * 0.002)) issues.push({ level: 'warning', code: 'VAT_NOT_STANDARD_RATE' });
    }
    return issues;
  }

  /**
   * Invoice math. Lines: { name, quantity, unitPrice, discount?, vatRate? }.
   * options.pricesIncludeVat: unit prices already include VAT (common in retail).
   * VAT is worked out per line and rounded to 2 decimals, then summed.
   */
  function calculate(lines, options) {
    const o = Object.assign({ pricesIncludeVat: false, vatRate: 0.15 }, options || {});
    const out = { lines: [], subtotal: 0, discount: 0, taxable: 0, vatTotal: 0, total: 0 };
    (lines || []).forEach((l, idx) => {
      const qty = Number(l.quantity), price = Number(l.unitPrice), disc = Number(l.discount || 0);
      const rate = l.vatRate == null ? o.vatRate : Number(l.vatRate);
      if (!(qty > 0) || !(price >= 0) || !(disc >= 0) || !(rate >= 0)) throw new Error('INVALID_LINE:' + idx);
      const gross = round2(qty * price);
      if (disc > gross) throw new Error('DISCOUNT_TOO_LARGE:' + idx);
      const afterDisc = round2(gross - disc);
      let net, vat;
      if (o.pricesIncludeVat) { net = round2(afterDisc / (1 + rate)); vat = round2(afterDisc - net); }
      else { net = afterDisc; vat = round2(net * rate); }
      const lineTotal = round2(net + vat);
      out.lines.push({ name: l.name || '', quantity: qty, unitPrice: price, discount: disc, vatRate: rate, net, vat, total: lineTotal });
      out.subtotal = round2(out.subtotal + (o.pricesIncludeVat ? round2(gross / (1 + rate)) : gross));
      out.discount = round2(out.discount + (o.pricesIncludeVat ? round2(disc / (1 + rate)) : disc));
      out.taxable = round2(out.taxable + net);
      out.vatTotal = round2(out.vatTotal + vat);
      out.total = round2(out.total + lineTotal);
    });
    return out;
  }

  const MESSAGES = {
    ar: {
      SELLER_NAME_REQUIRED: 'اكتب اسم البائع.', INVALID_VAT_NUMBER: 'الرقم الضريبي يجب أن يكون 15 خانة يبدأ وينتهي بالرقم 3.',
      INVALID_AMOUNT: 'المبلغ غير صحيح.', INVALID_DATE: 'التاريخ غير صحيح.', INVALID_BASE64: 'النص ليس Base64 صحيحاً.',
      TRUNCATED: 'البيانات ناقصة أو مقطوعة.', VALUE_TOO_LONG: 'أحد الحقول أطول من 255 بايت.',
      MISSING_TAG: 'ينقصها حقل إلزامي من حقول هيئة الزكاة.', VAT_NUMBER_FORMAT: 'الرقم الضريبي ليس 15 خانة تبدأ وتنتهي بـ 3.',
      TIMESTAMP_FORMAT: 'التاريخ والوقت ليسا بصيغة ISO 8601.', AMOUNT_FORMAT: 'المبالغ ليست بصيغة رقمية بخانتين عشريتين.',
      VAT_GREATER_THAN_TOTAL: 'الضريبة أكبر من الإجمالي.', VAT_NOT_STANDARD_RATE: 'الضريبة لا تساوي 15% من الإجمالي، تأكد إن كان فيها أصناف معفاة أو بنسبة أخرى.',
      INVALID_LINE: 'في أحد البنود كمية أو سعر غير صحيح.', DISCOUNT_TOO_LARGE: 'الخصم أكبر من قيمة البند.'
    },
    en: {
      SELLER_NAME_REQUIRED: 'Enter the seller name.', INVALID_VAT_NUMBER: 'The VAT number must be 15 digits starting and ending with 3.',
      INVALID_AMOUNT: 'Invalid amount.', INVALID_DATE: 'Invalid date.', INVALID_BASE64: 'The text is not valid Base64.',
      TRUNCATED: 'The data is incomplete or cut off.', VALUE_TOO_LONG: 'A field is longer than 255 bytes.',
      MISSING_TAG: 'A required ZATCA field is missing.', VAT_NUMBER_FORMAT: 'The VAT number is not 15 digits starting and ending with 3.',
      TIMESTAMP_FORMAT: 'The date and time are not in ISO 8601 format.', AMOUNT_FORMAT: 'Amounts are not plain numbers with 2 decimals.',
      VAT_GREATER_THAN_TOTAL: 'VAT is larger than the total.', VAT_NOT_STANDARD_RATE: 'VAT is not 15% of the total; check for exempt or zero-rated items.',
      INVALID_LINE: 'A line has an invalid quantity or price.', DISCOUNT_TOO_LARGE: 'A discount is larger than its line.'
    }
  };
  /** Human message for an error code such as "MISSING_TAG:total". */
  const message = (code, lang) => (MESSAGES[lang] || MESSAGES.en)[String(code).split(':')[0]] || code;

  return { encodeQr, decodeQr, checkQr, calculate, isoTimestamp, money, message, MESSAGES, TAGS };
}));
