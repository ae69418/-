const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_INDIC_ZERO = 0x06f0;

/**
 * Converts Eastern Arabic (٠-٩) and Persian (۰-۹) numerals to Western ASCII digits (0-9).
 */
export function normalizeArabicDigits(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
    } else if (code >= EXTENDED_ARABIC_INDIC_ZERO && code <= EXTENDED_ARABIC_INDIC_ZERO + 9) {
      out += String(code - EXTENDED_ARABIC_INDIC_ZERO);
    } else {
      out += raw[i];
    }
  }
  return out;
}

/**
 * Sanitizes a user amount string (accepting Arabic & English numerals + optional separators)
 * into clean ASCII digits string (or empty string).
 */
export function sanitizeDigitsInput(raw: string): string {
  const normalized = normalizeArabicDigits(String(raw ?? ''));
  const digitsOnly = normalized.replace(/[^\d]/g, '');
  if (!digitsOnly) return '';
  // Strip leading zeros except single '0'
  const stripped = digitsOnly.replace(/^0+(?=\d)/, '');
  // Cap at 12 digits (up to 999,999,999,999 — 999 billion)
  return stripped.slice(0, 12);
}

/**
 * Parses an amount string (with Arabic or English numerals) into a safe non-negative integer.
 */
export function parseAmountInput(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.floor(raw);
  }
  const digits = sanitizeDigitsInput(String(raw ?? ''));
  if (!digits) return 0;
  const parsed = Number.parseInt(digits, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

/**
 * Formats a numeric value with Western thousands separators (e.g. 1,000,000).
 */
export function formatThousands(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Math.trunc(value).toLocaleString('en-US');
}

const UNITS = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
];

const TEENS = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const TENS = [
  '',
  'عشرة',
  'عشرون',
  'ثلاثون',
  'أربعون',
  'خمسون',
  'ستون',
  'سبعون',
  'ثمانون',
  'تسعون',
];

const HUNDREDS = [
  '',
  'مئة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

interface ScaleForm {
  singular: string;
  dual: string;
  plural: string; // 3..10
  aboveTen: string; // 11..999
}

const SCALES: Array<ScaleForm | null> = [
  null,
  { singular: 'ألف', dual: 'ألفان', plural: 'آلاف', aboveTen: 'ألف' },
  { singular: 'مليون', dual: 'مليونان', plural: 'ملايين', aboveTen: 'مليون' },
  { singular: 'مليار', dual: 'ملياران', plural: 'مليارات', aboveTen: 'مليار' },
];

function convertGroupUnder1000(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;

  if (h > 0) {
    parts.push(HUNDREDS[h]);
  }

  if (rem > 0) {
    if (rem < 10) {
      parts.push(UNITS[rem]);
    } else if (rem === 10) {
      parts.push('عشرة');
    } else if (rem < 20) {
      parts.push(TEENS[rem - 10]);
    } else {
      const u = rem % 10;
      const t = Math.floor(rem / 10);
      if (u > 0) {
        parts.push(`${UNITS[u]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }

  return parts.join(' و');
}

function formatScaleGroup(groupValue: number, scaleIndex: number): string {
  if (groupValue <= 0) return '';
  const scale = SCALES[scaleIndex];
  if (!scale) {
    return convertGroupUnder1000(groupValue);
  }
  if (groupValue === 1) return scale.singular;
  if (groupValue === 2) return scale.dual;
  if (groupValue >= 3 && groupValue <= 10) {
    return `${convertGroupUnder1000(groupValue)} ${scale.plural}`;
  }
  // If remainder % 100 is 1 or 2 above 100 (e.g. 101, 102, 201), Arabic uses e.g. مئة وألف or مئة وواحد ألف
  return `${convertGroupUnder1000(groupValue)} ${scale.aboveTen}`;
}

/**
 * Converts a non-negative integer amount into Arabic Iraqi Dinar words.
 * Supports up to 999,999,999,999 (المليارات).
 * Returns empty string for 0 or invalid input.
 */
export function numberToArabicIraqiDinar(rawAmount: number | string): string {
  const n = typeof rawAmount === 'number' ? Math.floor(rawAmount) : parseAmountInput(rawAmount);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n > 999_999_999_999) {
    return `${formatThousands(n)} دينار عراقي`;
  }

  const groups: number[] = [];
  let remaining = n;
  while (remaining > 0) {
    groups.push(remaining % 1000);
    remaining = Math.floor(remaining / 1000);
  }

  const textParts: string[] = [];
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    const grp = groups[i];
    if (grp === 0) continue;
    const part = formatScaleGroup(grp, i);
    if (part) textParts.push(part);
  }

  if (textParts.length === 0) return '';
  return `${textParts.join(' و')} دينار عراقي`;
}
