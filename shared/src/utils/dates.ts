import type { DashboardPeriodPreset } from '../constants/permissions.js';

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/**
 * Get YYYY, MM, DD parts for a Date inside a specific IANA timezone.
 */
export function getZonedDateParts(
  date: Date,
  timeZone: string = DEFAULT_TIMEZONE,
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const hour = get('hour');
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: hour === 24 ? 0 : hour,
    minute: get('minute'),
    second: get('second'),
  };
}

/**
 * Compute receipt sequence period string (YYMM) in the business timezone.
 * Example: December 2026 => "2612"
 */
export function getReceiptPeriod(date: Date = new Date(), timeZone: string = DEFAULT_TIMEZONE): string {
  const { year, month } = getZonedDateParts(date, timeZone);
  const yy = String(year % 100).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return `${yy}${mm}`;
}

/**
 * Convert a local calendar date in a timezone (default Asia/Kolkata, UTC+05:30)
 * to a UTC Date representing the start or end of that local day.
 */
export function zonedDayBoundaryToUtc(
  year: number,
  month: number,
  day: number,
  boundary: 'start' | 'end',
  timeZone: string = DEFAULT_TIMEZONE,
): Date {
  // Compute timezone offset dynamically for the given calendar day using noon UTC as anchor
  const utcGuess = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const zoned = getZonedDateParts(utcGuess, timeZone);
  const zonedAsUtcMs = Date.UTC(
    zoned.year,
    zoned.month - 1,
    zoned.day,
    zoned.hour,
    zoned.minute,
    zoned.second,
  );
  const offsetMs = zonedAsUtcMs - utcGuess.getTime();

  const localMs =
    boundary === 'start'
      ? Date.UTC(year, month - 1, day, 0, 0, 0, 0)
      : Date.UTC(year, month - 1, day, 23, 59, 59, 999);
  return new Date(localMs - offsetMs);
}

/**
 * Resolve dashboard period presets to UTC Date ranges using the business timezone
 * and Indian Financial Year (April 1 – March 31 by default).
 */
export function resolvePeriodRange(
  preset: DashboardPeriodPreset,
  options?: {
    customStart?: string;
    customEnd?: string;
    timeZone?: string;
    fyStartMonth?: number;
    now?: Date;
  },
): { startDate: Date | null; endDate: Date | null; label: string } {
  const timeZone = options?.timeZone ?? DEFAULT_TIMEZONE;
  const fyStartMonth = options?.fyStartMonth ?? 4; // April
  const now = options?.now ?? new Date();
  const today = getZonedDateParts(now, timeZone);

  const mkStart = (y: number, m: number, d: number) =>
    zonedDayBoundaryToUtc(y, m, d, 'start', timeZone);
  const mkEnd = (y: number, m: number, d: number) =>
    zonedDayBoundaryToUtc(y, m, d, 'end', timeZone);

  switch (preset) {
    case 'TODAY':
      return {
        startDate: mkStart(today.year, today.month, today.day),
        endDate: mkEnd(today.year, today.month, today.day),
        label: 'Today',
      };
    case 'YESTERDAY': {
      const yDate = new Date(Date.UTC(today.year, today.month - 1, today.day - 1));
      const y = yDate.getUTCFullYear();
      const m = yDate.getUTCMonth() + 1;
      const d = yDate.getUTCDate();
      return {
        startDate: mkStart(y, m, d),
        endDate: mkEnd(y, m, d),
        label: 'Yesterday',
      };
    }
    case 'THIS_WEEK': {
      const anchor = new Date(Date.UTC(today.year, today.month - 1, today.day));
      const dayOfWeek = anchor.getUTCDay(); // 0=Sun..6=Sat
      const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      const monday = new Date(anchor.getTime() - diffToMonday * 86400000);
      return {
        startDate: mkStart(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate()),
        endDate: mkEnd(today.year, today.month, today.day),
        label: 'This Week',
      };
    }
    case 'THIS_MONTH':
      return {
        startDate: mkStart(today.year, today.month, 1),
        endDate: mkEnd(today.year, today.month, today.day),
        label: 'This Month',
      };
    case 'LAST_MONTH': {
      const lastDayPrev = new Date(Date.UTC(today.year, today.month - 1, 0));
      const y = lastDayPrev.getUTCFullYear();
      const m = lastDayPrev.getUTCMonth() + 1;
      const d = lastDayPrev.getUTCDate();
      return {
        startDate: mkStart(y, m, 1),
        endDate: mkEnd(y, m, d),
        label: 'Last Month',
      };
    }
    case 'THIS_FY': {
      const startYear = today.month >= fyStartMonth ? today.year : today.year - 1;
      const endYear = startYear + 1;
      const endMonth = fyStartMonth === 1 ? 12 : fyStartMonth - 1;
      const endDay = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
      return {
        startDate: mkStart(startYear, fyStartMonth, 1),
        endDate: mkEnd(endYear, endMonth, endDay),
        label: `FY ${startYear}-${String(endYear % 100).padStart(2, '0')}`,
      };
    }
    case 'CUSTOM': {
      const parseIsoDate = (val?: string) => {
        if (!val) return null;
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val.trim());
        if (!m) {
          const parsed = new Date(val);
          return Number.isNaN(parsed.getTime()) ? null : parsed;
        }
        return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
      };
      const s = parseIsoDate(options?.customStart);
      const e = parseIsoDate(options?.customEnd);
      const startDate =
        s instanceof Date ? s : s ? mkStart(s.y, s.m, s.d) : mkStart(today.year, today.month, 1);
      const endDate =
        e instanceof Date ? e : e ? mkEnd(e.y, e.m, e.d) : mkEnd(today.year, today.month, today.day);
      return { startDate, endDate, label: 'Custom Range' };
    }
    case 'ALL_TIME':
    default:
      return { startDate: null, endDate: null, label: 'All Time' };
  }
}

export function formatReceiptDate(date: Date | string, timeZone: string = DEFAULT_TIMEZONE): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  const parts = getZonedDateParts(d, timeZone);
  return `${parts.year}/${String(parts.month).padStart(2, '0')}/${String(parts.day).padStart(2, '0')}`;
}

export function formatDisplayDateTime(date: Date | string, timeZone: string = DEFAULT_TIMEZONE): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatDisplayDate(date: Date | string, timeZone: string = DEFAULT_TIMEZONE): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function daysBetween(from: Date, to: Date = new Date()): number {
  const diff = to.getTime() - from.getTime();
  return Math.max(0, Math.floor(diff / 86400000));
}
