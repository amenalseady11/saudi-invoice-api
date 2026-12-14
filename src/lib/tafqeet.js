/*!
 * tafqeet-js: write money amounts in Arabic (and English) words.
 * تفقيط المبالغ بالعربي للفواتير والشيكات والسندات.
 * MIT License, https://github.com/amenalseady11/tafqeet-js
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Tafqeet = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Currencies. Each noun lists the forms Arabic grammar needs after a number:
  // sing (1, 100, 1000...), dual (2), plural (3-10), acc (11-99, accusative).
  // gender is the noun's gender: the numbers 1-19 agree with it.
  // ---------------------------------------------------------------------------
  const N = (sing, dual, plural, acc, gender) => ({ sing, dual, plural, acc, gender });

  const CURRENCIES = {
    SAR: {
      decimals: 2,
      main: N('ريال', 'ريالان', 'ريالات', 'ريالاً', 'm'),
      adj: N('سعودي', 'سعوديان', 'سعودية', 'سعودياً'),
      sub: N('هللة', 'هللتان', 'هللات', 'هللة', 'f'),
      en: ['Saudi Riyal', 'Saudi Riyals', 'Halala', 'Halalas']
    },
    USD: {
      decimals: 2,
      main: N('دولار', 'دولاران', 'دولارات', 'دولاراً', 'm'),
      adj: N('أمريكي', 'أمريكيان', 'أمريكية', 'أمريكياً'),
      sub: N('سنت', 'سنتان', 'سنتات', 'سنتاً', 'm'),
      en: ['US Dollar', 'US Dollars', 'Cent', 'Cents']
    },
    EUR: {
      decimals: 2,
      main: N('يورو', 'يورو', 'يورو', 'يورو', 'm'),
      sub: N('سنت', 'سنتان', 'سنتات', 'سنتاً', 'm'),
      en: ['Euro', 'Euros', 'Cent', 'Cents']
    },
    AED: {
      decimals: 2,
      main: N('درهم', 'درهمان', 'دراهم', 'درهماً', 'm'),
      adj: N('إماراتي', 'إماراتيان', 'إماراتية', 'إماراتياً'),
      sub: N('فلس', 'فلسان', 'فلوس', 'فلساً', 'm'),
      en: ['UAE Dirham', 'UAE Dirhams', 'Fils', 'Fils']
    },
    QAR: {
      decimals: 2,
      main: N('ريال', 'ريالان', 'ريالات', 'ريالاً', 'm'),
      adj: N('قطري', 'قطريان', 'قطرية', 'قطرياً'),
      sub: N('درهم', 'درهمان', 'دراهم', 'درهماً', 'm'),
      en: ['Qatari Riyal', 'Qatari Riyals', 'Dirham', 'Dirhams']
    },
    KWD: {
      decimals: 3,
      main: N('دينار', 'ديناران', 'دنانير', 'ديناراً', 'm'),
      adj: N('كويتي', 'كويتيان', 'كويتية', 'كويتياً'),
      sub: N('فلس', 'فلسان', 'فلوس', 'فلساً', 'm'),
      en: ['Kuwaiti Dinar', 'Kuwaiti Dinars', 'Fils', 'Fils']
    },
    BHD: {
      decimals: 3,
      main: N('دينار', 'ديناران', 'دنانير', 'ديناراً', 'm'),
      adj: N('بحريني', 'بحرينيان', 'بحرينية', 'بحرينياً'),
      sub: N('فلس', 'فلسان', 'فلوس', 'فلساً', 'm'),
      en: ['Bahraini Dinar', 'Bahraini Dinars', 'Fils', 'Fils']
    },
    OMR: {
      decimals: 3,
      main: N('ريال', 'ريالان', 'ريالات', 'ريالاً', 'm'),
      adj: N('عماني', 'عمانيان', 'عمانية', 'عمانياً'),
      sub: N('بيسة', 'بيستان', 'بيسات', 'بيسة', 'f'),
      en: ['Omani Rial', 'Omani Rials', 'Baisa', 'Baisa']
    },
    EGP: {
      decimals: 2,
      main: N('جنيه', 'جنيهان', 'جنيهات', 'جنيهاً', 'm'),
      adj: N('مصري', 'مصريان', 'مصرية', 'مصرياً'),
      sub: N('قرش', 'قرشان', 'قروش', 'قرشاً', 'm'),
      en: ['Egyptian Pound', 'Egyptian Pounds', 'Piastre', 'Piastres']
    },
    YER: {
      decimals: 2,
      main: N('ريال', 'ريالان', 'ريالات', 'ريالاً', 'm'),
      adj: N('يمني', 'يمنيان', 'يمنية', 'يمنياً'),
      sub: N('فلس', 'فلسان', 'فلوس', 'فلساً', 'm'),
      en: ['Yemeni Rial', 'Yemeni Rials', 'Fils', 'Fils']
    },
    JOD: {
      decimals: 3,
      main: N('دينار', 'ديناران', 'دنانير', 'ديناراً', 'm'),
      adj: N('أردني', 'أردنيان', 'أردنية', 'أردنياً'),
      sub: N('فلس', 'فلسان', 'فلوس', 'فلساً', 'm'),
      en: ['Jordanian Dinar', 'Jordanian Dinars', 'Fils', 'Fils']
    }
  };

  const ONES = {
    m: ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة'],
    f: ['', 'واحدة', 'اثنتان', 'ثلاث', 'أربع', 'خمس', 'ست', 'سبع', 'ثماني', 'تسع', 'عشر']
  };
  const TEENS = {
    m: ['أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'],
    f: ['إحدى عشرة', 'اثنتا عشرة', 'ثلاث عشرة', 'أربع عشرة', 'خمس عشرة', 'ست عشرة', 'سبع عشرة', 'ثماني عشرة', 'تسع عشرة']
  };
  const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const UNIT_IN_TENS = { m: ['', 'واحد', 'اثنان'], f: ['', 'إحدى', 'اثنتان'] };

  // Scale words: thousand, million, billion, trillion (all masculine).
  const SCALES = [
    null,
    N('ألف', 'ألفان', 'آلاف', 'ألفاً', 'm'),
    N('مليون', 'مليونان', 'ملايين', 'مليوناً', 'm'),
    N('مليار', 'ملياران', 'مليارات', 'ملياراً', 'm'),
    N('تريليون', 'تريليونان', 'تريليونات', 'تريليوناً', 'm')
  ];

  function hundredsWord(h, mia, construct) {
    if (h === 0) return '';
    if (h === 1) return mia;
    const stem = mia.slice(0, -1) + 'ت'; // مائة → مائت
  if (h === 2) return construct ? stem + 'ا' : stem + 'ان';
    const unit = ONES.f[h] === 'ثماني' ? 'ثمان' : ONES.f[h];
    return unit + mia;
  }

  /** Words for 1..999. `construct` = the next word is a noun in idafa (مائتا ريال). */
  function below1000(n, gender, mia, construct) {
    const h = Math.floor(n / 100), r = n % 100;
    const parts = [];
    if (h) parts.push(hundredsWord(h, mia, construct && r === 0));
    if (r) {
      if (r <= 10) parts.push(ONES[gender][r]);
      else if (r < 20) parts.push(TEENS[gender][r - 11]);
      else {
        const u = r % 10, t = Math.floor(r / 10);
        const unit = u === 0 ? '' : (u <= 2 ? UNIT_IN_TENS[gender][u] : ONES[gender][u]);
        parts.push(unit ? unit + ' و' + TENS[t] : TENS[t]);
      }
    }
    return parts.join(' و');
  }

  /**
   * "number + counted noun" for count >= 1, following the rules used on
   * cheques and invoices:
   *   1 → noun + واحد, 2 → dual, 3-10 → plural, 11-99 → accusative singular,
   *   100, 1000 ... → singular (genitive).
   * Returns { words, form } where form says which noun form was used.
   */
  function counted(count, noun, mia, opts) {
    opts = opts || {};
    if (count === 1) return { form: 'one', words: opts.omitOne ? noun.sing : noun.sing + ' ' + ONES[noun.gender][1] };
    if (count === 2) return { form: 'dual', words: opts.construct ? noun.dual.replace(/ان$/, 'ا') : noun.dual };
    const r = count % 100;
    let form;
    if (r >= 3 && r <= 10) form = 'plural';
    else if (r >= 11 && r <= 99) form = 'acc';
    else form = 'sing';
    const num = numberWords(count, noun.gender, mia, form === 'sing');
    // A scale word followed by the currency noun is in idafa: أحد عشر ألف ريال.
    const nounWord = form === 'plural' ? noun.plural : (form === 'acc' && !opts.construct) ? noun.acc : noun.sing;
    return { form, words: num + ' ' + nounWord };
  }

  /** Plain words for a whole number (no counted noun), 0 → صفر. */
  function numberWords(n, gender, mia, construct) {
    if (n === 0) return 'صفر';
    gender = gender || 'm';
    mia = mia || 'مائة';
    const groups = [];
    let x = n;
    while (x > 0) { groups.push(x % 1000); x = Math.floor(x / 1000); }
    if (groups.length > SCALES.length) throw new RangeError('Number is too large');
    const parts = [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if (!g) continue;
      const isLast = groups.slice(0, i).every(v => v === 0);
      if (i === 0) {
        parts.push(below1000(g, gender, mia, construct));
      } else {
        const scale = SCALES[i];
        // 2000 riyals → ألفا ريال, 11000 → أحد عشر ألف ريال (idafa) when the
        // scale word is the last word before the currency noun.
        const c = counted(g, scale, mia, { omitOne: true, construct: construct && isLast });
        parts.push(c.words);
      }
    }
    return parts.join(' و');
  }

  /** Turn "1,234.5" / 1234.5 into { int, frac } integers without float errors. */
  function splitAmount(amount, decimals) {
    let s = typeof amount === 'number' ? amount.toFixed(decimals) : String(amount).trim();
    s = s.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6F0));
    s = s.replace(/[,،\s_]/g, '').replace('٫', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) throw new TypeError('Amount must be a non-negative number, got "' + amount + '"');
    let [i, f = ''] = s.split('.');
    // Round half up to the currency's decimals using integer math.
    let units = BigInt(i) * 10n ** BigInt(decimals);
    const fracDigits = (f + '0'.repeat(decimals + 1)).slice(0, decimals + 1);
    let minor = BigInt(fracDigits.slice(0, decimals) || '0');
    if (Number(fracDigits[decimals]) >= 5) minor += 1n;
    units += minor;
    const base = 10n ** BigInt(decimals);
    const intPart = units / base;
    if (intPart > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Amount is too large');
    return { int: Number(intPart), frac: Number(units % base) };
  }

  function withAdj(c, adj) {
    if (!adj) return c.words;
    if (c.form === 'one') {
      // ريال واحد → ريال سعودي واحد
      const parts = c.words.split(' ');
      return parts.slice(0, -1).join(' ') + ' ' + adj.sing + ' ' + parts[parts.length - 1];
    }
    const a = c.form === 'dual' ? adj.dual : c.form === 'plural' ? adj.plural : c.form === 'acc' ? adj.acc : adj.sing;
    return c.words + ' ' + a;
  }

  /**
   * Arabic words for a money amount.
   * @param {number|string} amount  e.g. 1250.75 or "1,250.75" or "١٢٥٠٫٧٥"
   * @param {object} [options]
   *   currency: 'SAR' (default) | 'USD' | 'EUR' | 'AED' | 'QAR' | 'KWD' | 'BHD' | 'OMR' | 'EGP' | 'YER' | 'JOD' | custom object
   *   prefix:   text before the amount, default 'فقط' ('' to remove)
   *   suffix:   text after the amount, default 'لا غير' ('' to remove)
   *   showAdjective: add the nationality (ريالاً سعودياً), default true
   *   hundred:  'مائة' (default) or 'مئة'
   */
  function tafqeet(amount, options) {
    const o = Object.assign({ currency: 'SAR', prefix: 'فقط', suffix: 'لا غير', showAdjective: true, hundred: 'مائة' }, options || {});
    const cur = typeof o.currency === 'object' ? o.currency : CURRENCIES[String(o.currency).toUpperCase()];
    if (!cur) throw new Error('Unknown currency: ' + o.currency);
    const { int, frac } = splitAmount(amount, cur.decimals);
    const adj = o.showAdjective ? cur.adj : null;
    const parts = [];
    if (int > 0) parts.push(withAdj(counted(int, cur.main, o.hundred), adj));
    if (frac > 0) parts.push(counted(frac, cur.sub, o.hundred).words);
    let text = parts.length ? parts.join(' و') : 'صفر ' + cur.main.sing + (adj ? ' ' + adj.sing : '');
    if (o.prefix) text = o.prefix + ' ' + text;
    if (o.suffix) text = text + ' ' + o.suffix;
    return text;
  }

  // ------------------------------- English ---------------------------------
  const EN_ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const EN_SCALES = ['', 'thousand', 'million', 'billion', 'trillion'];

  function enBelow1000(n) {
    const h = Math.floor(n / 100), r = n % 100, out = [];
    if (h) out.push(EN_ONES[h] + ' hundred');
    if (r) out.push(r < 20 ? EN_ONES[r] : EN_TENS[Math.floor(r / 10)] + (r % 10 ? '-' + EN_ONES[r % 10] : ''));
    return out.join(' ');
  }

  function numberWordsEn(n) {
    if (n === 0) return 'zero';
    const out = [];
    let i = 0;
    while (n > 0) {
      const g = n % 1000;
      if (g) out.unshift(enBelow1000(g) + (EN_SCALES[i] ? ' ' + EN_SCALES[i] : ''));
      n = Math.floor(n / 1000); i++;
    }
    return out.join(' ');
  }

  /** English words for a money amount: "One thousand Saudi Riyals and fifty Halalas only". */
  function tafqeetEn(amount, options) {
    const o = Object.assign({ currency: 'SAR', suffix: 'only' }, options || {});
    const cur = typeof o.currency === 'object' ? o.currency : CURRENCIES[String(o.currency).toUpperCase()];
    if (!cur) throw new Error('Unknown currency: ' + o.currency);
    const { int, frac } = splitAmount(amount, cur.decimals);
    const [one, many, subOne, subMany] = cur.en;
    const parts = [];
    if (int > 0 || frac === 0) parts.push(numberWordsEn(int) + ' ' + (int === 1 ? one : many));
    if (frac > 0) parts.push(numberWordsEn(frac) + ' ' + (frac === 1 ? subOne : subMany));
    let text = parts.join(' and ');
    if (o.suffix) text += ' ' + o.suffix;
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  return {
    tafqeet,
    tafqeetEn,
    numberToArabicWords: (n, gender) => numberWords(n, gender === 'f' ? 'f' : 'm'),
    numberToEnglishWords: numberWordsEn,
    currencies: Object.keys(CURRENCIES),
    CURRENCIES
  };
}));
