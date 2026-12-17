export const BAGHDAD_TIMEZONE = 'Asia/Baghdad';

export const IRAQI_GREGORIAN_MONTHS = [
  'كانون الثاني',
  'شباط',
  'آذار',
  'نيسان',
  'أيار',
  'حزيران',
  'تموز',
  'آب',
  'أيلول',
  'تشرين الأول',
  'تشرين الثاني',
  'كانون الأول',
] as const;

const WEEKDAY_MAP: Record<string, string> = {
  Sun: 'الأحد',
  Mon: 'الاثنين',
  Tue: 'الثلاثاء',
  Wed: 'الأربعاء',
  Thu: 'الخميس',
  Fri: 'الجمعة',
  Sat: 'السبت',
};

function parseDateSafe(isoOrYmd: string | Date): Date | null {
  if (isoOrYmd instanceof Date) {
    return Number.isNaN(isoOrYmd.getTime()) ? null : isoOrYmd;
  }
  const raw = String(isoOrYmd || '').trim();
  if (!raw) return null;
  // Anchor date-only YYYY-MM-DD at Baghdad noon so timezone conversion never shifts the day
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T12:00:00+03:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function extractBaghdadParts(d: Date): {
  weekdayAr: string;
  day: number;
  monthAr: string;
  monthNum: number;
  year: number;
  hour12: number;
  minutePadded: string;
  periodAr: 'ص' | 'م';
} {
  const formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory', {
    timeZone: BAGHDAD_TIMEZONE,
    weekday: 'short',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  const parts = formatter.formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || '';

  const weekdayEn = get('weekday');
  const year = Number.parseInt(get('year'), 10);
  const monthNum = Number.parseInt(get('month'), 10);
  const day = Number.parseInt(get('day'), 10);
  const hour12 = Number.parseInt(get('hour'), 10) || 12;
  const minutePadded = get('minute').padStart(2, '0');
  const dayPeriod = get('dayPeriod').toUpperCase();

  return {
    weekdayAr: WEEKDAY_MAP[weekdayEn] || '',
    day,
    monthAr: IRAQI_GREGORIAN_MONTHS[Math.max(0, Math.min(11, monthNum - 1))],
    monthNum,
    year,
    hour12,
    minutePadded,
    periodAr: dayPeriod === 'AM' ? 'ص' : 'م',
  };
}

/**
 * Formats an ISO timestamp (or Date) into full Iraqi Gregorian date + time in Asia/Baghdad:
 * Example: "الثلاثاء 15 كانون الأول 2026 - 8:32 م"
 */
export function formatBaghdadDateTime(isoOrDate: string | Date): string {
  const rawStr = typeof isoOrDate === 'string' ? isoOrDate.trim() : '';
  const d = parseDateSafe(isoOrDate);
  if (!d) return rawStr;
  // If passed a pure YYYY-MM-DD date without time, return full weekday + date
  if (rawStr && /^\d{4}-\d{2}-\d{2}$/.test(rawStr)) {
    return formatBaghdadDateFull(d);
  }
  const p = extractBaghdadParts(d);
  return `${p.weekdayAr} ${p.day} ${p.monthAr} ${p.year} - ${p.hour12}:${p.minutePadded} ${p.periodAr}`;
}

/**
 * Formats an ISO or YYYY-MM-DD date into Gregorian Iraqi date with weekday:
 * Example: "الثلاثاء 15 كانون الأول 2026"
 */
export function formatBaghdadDateFull(isoOrYmd: string | Date): string {
  const d = parseDateSafe(isoOrYmd);
  if (!d) return typeof isoOrYmd === 'string' ? isoOrYmd : '';
  const p = extractBaghdadParts(d);
  return `${p.weekdayAr} ${p.day} ${p.monthAr} ${p.year}`;
}

/**
 * Formats an ISO or YYYY-MM-DD date into compact Gregorian Iraqi date:
 * Example: "15 كانون الأول 2026"
 */
export function formatBaghdadDate(isoOrYmd: string | Date): string {
  const d = parseDateSafe(isoOrYmd);
  if (!d) return typeof isoOrYmd === 'string' ? isoOrYmd : '';
  const p = extractBaghdadParts(d);
  return `${p.day} ${p.monthAr} ${p.year}`;
}

/**
 * Formats time only in Asia/Baghdad:
 * Example: "8:32 م"
 */
export function formatBaghdadTime(isoOrDate: string | Date = new Date()): string {
  const d = parseDateSafe(isoOrDate);
  if (!d) return '';
  const p = extractBaghdadParts(d);
  return `${p.hour12}:${p.minutePadded} ${p.periodAr}`;
}

/**
 * Returns today's YYYY-MM-DD string in Asia/Baghdad timezone.
 */
export function getBaghdadTodayYmd(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BAGHDAD_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}
