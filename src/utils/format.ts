// Locale-aware formatting. The locale comes from the selected language (see LANG_META in guitext.ts).
import { gt, isolate, langMeta } from "../guitext.ts";
import { formatPaise } from "../domain/money.ts";
import { dayTime } from "../domain/day.ts";

// Building an Intl formatter costs far more than using it, and long lists format hundreds of dates.
const formatters = new Map<string, Intl.DateTimeFormat>();
function dateFormat(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const id = `${langMeta().locale}/${key}`;
  let f = formatters.get(id);
  if (!f) formatters.set(id, (f = new Intl.DateTimeFormat(langMeta().locale, options)));
  return f;
}

export function formatDateTime(ms: number): string {
  return dateFormat("time", { dateStyle: "medium", timeStyle: "short" }).format(ms);
}

/** "Thu, 24 Dec" style heading for a "YYYY-MM-DD" day. */
export function formatDay(day: string): string {
  return dateFormat("day", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(dayTime(day));
}

export function formatWeekday(day: string): string {
  return dateFormat("weekday", { weekday: "short" }).format(dayTime(day));
}

export const money = (paise: number): string => isolate(formatPaise(paise, gt().currencySymbol));

export function compareNames(a: string, b: string): number {
  return a.localeCompare(b, langMeta().locale, { sensitivity: "base" });
}

/** Joins non-empty parts with the language's separators. */
export const joinDot = (...parts: (string | null | undefined)[]): string => parts.filter(Boolean).join(gt().common.sep);
export const joinList = (parts: readonly string[]): string => parts.map(isolate).join(gt().common.listSep);
