/*!
 * saudi-validators: check Saudi IBANs (with bank name), national ID / Iqama
 * numbers, VAT registration numbers and mobile numbers.
 * MIT License, https://github.com/amenalseady11/saudi-validators
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SaudiValidators = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Bank identifiers: the 2 digits after "SAkk" in a Saudi IBAN.
  // Mergers: Samba (40) is now part of SNB, Alawwal (50) of Saudi Awwal Bank (SAB).
  const BANKS = {
    '05': { en: 'Alinma Bank', ar: 'مصرف الإنماء' },
    '10': { en: 'Saudi National Bank (SNB)', ar: 'البنك الأهلي السعودي' },
    '15': { en: 'Bank Albilad', ar: 'بنك البلاد' },
    '20': { en: 'Riyad Bank', ar: 'بنك الرياض' },
    '30': { en: 'Arab National Bank', ar: 'البنك العربي الوطني' },
    '40': { en: 'Samba (now Saudi National Bank)', ar: 'سامبا (الآن البنك الأهلي السعودي)', legacy: true },
    '45': { en: 'Saudi Awwal Bank (SAB)', ar: 'البنك السعودي الأول' },
    '50': { en: 'Alawwal (now Saudi Awwal Bank)', ar: 'الأول (الآن البنك السعودي الأول)', legacy: true },
    '55': { en: 'Banque Saudi Fransi', ar: 'البنك السعودي الفرنسي' },
    '60': { en: 'Bank AlJazira', ar: 'بنك الجزيرة' },
    '65': { en: 'Saudi Investment Bank', ar: 'البنك السعودي للاستثمار' },
    '71': { en: 'National Bank of Bahrain', ar: 'بنك البحرين الوطني' },
    '75': { en: 'National Bank of Kuwait', ar: 'بنك الكويت الوطني' },
    '76': { en: 'Bank Muscat', ar: 'بنك مسقط' },
    '80': { en: 'Al Rajhi Bank', ar: 'مصرف الراجحي' },
    '81': { en: 'Deutsche Bank', ar: 'دويتشه بنك' },
    '82': { en: 'National Bank of Pakistan', ar: 'البنك الوطني الباكستاني' },
    '84': { en: 'Ziraat Bankası', ar: 'بنك زراعات التركي' },
    '86': { en: 'JPMorgan Chase Bank', ar: 'جي بي مورغان تشيس' },
    '90': { en: 'Gulf International Bank', ar: 'بنك الخليج الدولي' },
    '95': { en: 'Emirates NBD', ar: 'بنك الإمارات دبي الوطني' }
  };

  /** Arabic-Indic and Persian digits → ASCII, and remove spaces, dashes and dots. */
  function clean(value) {
    return String(value == null ? '' : value)
      .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6F0))
      .replace(/[\s\-.‏‎]/g, '')
      .toUpperCase();
  }

  /** ISO 13616 mod-97 check on any IBAN (string arithmetic, no BigInt needed). */
  function ibanMod97(iban) {
    const rearranged = iban.slice(4) + iban.slice(0, 4);
    let rem = 0;
    for (const ch of rearranged) {
      const v = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
      for (const d of v) rem = (rem * 10 + Number(d)) % 97;
    }
    return rem;
  }

  const fail = (code, extra) => Object.assign({ valid: false, error: code }, extra);

  /**
   * Validate a Saudi IBAN: SA + 2 check digits + 2-digit bank code + 18-character account.
   * @returns {{valid:boolean, error?:string, iban?:string, formatted?:string, bankCode?:string,
   *            bank?:{en:string, ar:string, legacy?:boolean}|null, account?:string}}
   */
  function validateIban(value) {
    const iban = clean(value);
    if (!iban) return fail('EMPTY');
    if (!iban.startsWith('SA')) return fail('NOT_SAUDI');
    if (iban.length !== 24) return fail('LENGTH', { length: iban.length });
    if (!/^SA\d{4}[0-9A-Z]{18}$/.test(iban)) return fail('FORMAT');
    if (ibanMod97(iban) !== 1) return fail('CHECKSUM');
    const bankCode = iban.slice(4, 6);
    return {
      valid: true,
      iban,
      formatted: iban.replace(/(.{4})/g, '$1 ').trim(),
      bankCode,
      bank: BANKS[bankCode] || null,
      account: iban.slice(6)
    };
  }

  /** Make a valid Saudi IBAN from a bank code and an account number (left-padded to 18). For tests and tooling. */
  function buildIban(bankCode, account) {
    const bban = String(bankCode).padStart(2, '0') + clean(account).padStart(18, '0');
    if (!/^\d{2}[0-9A-Z]{18}$/.test(bban)) throw new Error('Bank code must be 2 digits and the account at most 18 characters');
    const check = 98 - ibanMod97('SA00' + bban);
    return 'SA' + String(check).padStart(2, '0') + bban;
  }

  /**
   * Validate a Saudi national ID (starts with 1) or Iqama / resident ID (starts with 2).
   * 10 digits with a Luhn check digit.
   */
  function validateNationalId(value) {
    const id = clean(value);
    if (!id) return fail('EMPTY');
    if (!/^\d+$/.test(id)) return fail('FORMAT');
    if (id.length !== 10) return fail('LENGTH', { length: id.length });
    if (id[0] !== '1' && id[0] !== '2') return fail('PREFIX');
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      let d = Number(id[i]);
      if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
      sum += d;
    }
    if (sum % 10 !== 0) return fail('CHECKSUM');
    return { valid: true, id, type: id[0] === '1' ? 'citizen' : 'resident' };
  }

  /** ZATCA VAT registration number: 15 digits that start and end with 3. */
  function validateVatNumber(value) {
    const vat = clean(value);
    if (!vat) return fail('EMPTY');
    if (!/^\d+$/.test(vat)) return fail('FORMAT');
    if (vat.length !== 15) return fail('LENGTH', { length: vat.length });
    if (vat[0] !== '3' || vat[14] !== '3') return fail('PREFIX');
    return { valid: true, vat };
  }

  /**
   * Saudi mobile number in any common form: 05XXXXXXXX, 5XXXXXXXX, +9665XXXXXXXX, 009665XXXXXXXX.
   * Returns the E.164 form (+9665XXXXXXXX) and the local form (05XXXXXXXX).
   */
  function validateMobile(value) {
    let n = clean(value).replace(/[()]/g, '');
    if (!n) return fail('EMPTY');
    if (n.startsWith('+')) n = n.slice(1);
    if (n.startsWith('00')) n = n.slice(2);
    if (n.startsWith('966')) n = n.slice(3);
    if (n.startsWith('0')) n = n.slice(1);
    if (!/^\d+$/.test(n)) return fail('FORMAT');
    if (n.length !== 9) return fail('LENGTH', { length: n.length });
    if (n[0] !== '5') return fail('PREFIX');
    return { valid: true, e164: '+966' + n, local: '0' + n };
  }

  /** Guess what a value is and validate it. Useful for "paste anything" boxes and bulk checks. */
  function detect(value) {
    const v = clean(value);
    if (v.startsWith('SA')) return Object.assign({ kind: 'iban' }, validateIban(v));
    const digits = v.replace(/^\+/, '');
    if (/^\d{15}$/.test(digits) && digits[0] === '3') return Object.assign({ kind: 'vat' }, validateVatNumber(digits));
    if (/^\d{10}$/.test(digits) && (digits[0] === '1' || digits[0] === '2')) return Object.assign({ kind: 'nationalId' }, validateNationalId(digits));
    if (/^(\+|00)?(966)?0?5\d{8}$/.test(v)) return Object.assign({ kind: 'mobile' }, validateMobile(v));
    return Object.assign({ kind: 'unknown' }, fail('UNKNOWN'));
  }

  const MESSAGES = {
    ar: {
      EMPTY: 'الحقل فارغ.', NOT_SAUDI: 'الآيبان السعودي يبدأ بـ SA.', FORMAT: 'فيه رموز غير مسموحة.',
      LENGTH: 'عدد الخانات غير صحيح.', CHECKSUM: 'رقم التحقق غير صحيح، غالباً في الرقم خطأ كتابي.',
      PREFIX: 'بداية الرقم غير صحيحة.', UNKNOWN: 'لم أتعرّف على نوع الرقم.'
    },
    en: {
      EMPTY: 'The value is empty.', NOT_SAUDI: 'A Saudi IBAN starts with SA.', FORMAT: 'It contains characters that are not allowed.',
      LENGTH: 'Wrong number of characters.', CHECKSUM: 'The check digits do not match, probably a typo.',
      PREFIX: 'The number starts with the wrong digit.', UNKNOWN: 'Could not tell what kind of number this is.'
    }
  };

  return { validateIban, validateNationalId, validateVatNumber, validateMobile, detect, buildIban, BANKS, MESSAGES };
}));
