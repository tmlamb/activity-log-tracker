import { getCalendars, getLocales } from "expo-localization";

/*
 * Dates and times in the user's regional formats, as iOS apps show them. The
 * app's text is English, so the words stay English (month names) while the
 * order, separators and 12- or 24-hour clock follow the device's Region and
 * 24-Hour Time settings: "Nov 28, 9:41 PM" in the US, "28 Nov, 21:41" in the
 * UK.
 */

/** English in the device's region, e.g. `en-GB`; `en-US` when unknown. */
function formatLocale() {
  const region = getLocales()[0].regionCode;
  if (!region) return "en-US";
  try {
    return Intl.getCanonicalLocales(`en-${region}`)[0] ?? "en-US";
  } catch {
    return "en-US";
  }
}

/** The device's 24-Hour Time setting; undefined leaves it to the region. */
function hour12() {
  const uses24hourClock = getCalendars()[0].uses24hourClock;
  return uses24hourClock == null ? undefined : !uses24hourClock;
}

// Creating a formatter is slow next to using one, and lists format many dates.
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(options: Intl.DateTimeFormatOptions, clock = false) {
  const locale = formatLocale();
  const hourCycle = clock ? hour12() : undefined;
  const key = `${locale}|${hourCycle}|${JSON.stringify(options)}`;
  let cached = formatters.get(key);
  if (!cached) {
    cached = new Intl.DateTimeFormat(locale, {
      ...options,
      ...(hourCycle === undefined ? {} : { hour12: hourCycle }),
    });
    formatters.set(key, cached);
  }
  return cached;
}

const TIME = { hour: "numeric", minute: "2-digit" } as const;
const MONTH_DAY = { month: "short", day: "numeric" } as const;

/** A date with its year: "Nov 28, 2026". */
export function formatDate(date: Date) {
  return formatter({ ...MONTH_DAY, year: "numeric" }).format(date);
}

/** A time of day: "9:41 PM" or "21:41". */
export function formatTime(date: Date) {
  return formatter(TIME, true).format(date);
}

/** A day and time without the year: "Nov 28, 9:41 PM". */
export function formatDayAndTime(date: Date) {
  return formatter({ ...MONTH_DAY, ...TIME }, true).format(date);
}

/** A compact numeric day for chart labels: "11/28" or "28/11". */
export function formatNumericDay(date: Date) {
  return formatter({ month: "numeric", day: "numeric" }).format(date);
}

/**
 * A span of days without the year, naming a shared month once: "Nov 2-8" or
 * "2-8 Nov", and "Nov 30-Dec 6" or "30 Nov-6 Dec" across months.
 */
export function formatDayRange(start: Date, end: Date) {
  const monthDay = formatter(MONTH_DAY);
  const sameMonth =
    start.getFullYear() === end.getFullYear() &&
    start.getMonth() === end.getMonth();
  if (!sameMonth) return `${monthDay.format(start)}-${monthDay.format(end)}`;
  const day = formatter({ day: "numeric" });
  // The month is a word, so text starting with a digit puts the day first.
  const first = monthDay.format(start);
  return /^\d/.test(first)
    ? `${day.format(start)}-${monthDay.format(end)}`
    : `${first}-${day.format(end)}`;
}
