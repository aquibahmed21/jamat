// Calendar days as "YYYY-MM-DD" in the device's local time.
const pad = (n: number) => String(n).padStart(2, "0");

export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local noon of the day, so adding days never trips over daylight-saving changes. */
export function dayTime(day: string): number {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}

export function addDays(day: string, n: number): string {
  const d = new Date(dayTime(day));
  d.setDate(d.getDate() + n);
  return dayKey(d.getTime());
}

/** Today when the Jamaat is running today, otherwise the nearest day of the Jamaat. */
export function defaultDay(jamaat: { startAt: number; endAt: number | null }, now: number): string {
  if (now < jamaat.startAt) return dayKey(jamaat.startAt);
  if (jamaat.endAt !== null && now >= jamaat.endAt) return dayKey(jamaat.endAt - 1);
  return dayKey(now);
}
