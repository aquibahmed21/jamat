import type { Jamaat, Member } from "../model/types.ts";

// Presence rule: a member is present over the half-open interval [joinAt, leaveAt), except during their absences,
// each also half-open [from, to): absent at `from`, present again at `to`. leaveAt === null means still present.
type Span = Pick<Member, "joinAt" | "leaveAt"> & Partial<Pick<Member, "absences">>;

const inStay = (m: Span, t: number): boolean => t >= m.joinAt && (m.leaveAt === null || t < m.leaveAt);

/** Inside their stay but temporarily away at `t`. */
export function isAwayAt(m: Span, t: number): boolean {
  return inStay(m, t) && (m.absences ?? []).some((a) => t >= a.from && t < a.to);
}

export function isPresentAt(m: Span, t: number): boolean {
  return inStay(m, t) && !isAwayAt(m, t);
}

/** Milliseconds a member was present within [from, to). Zero for empty or reversed windows. */
export function presenceOverlapMs(m: Span, from: number, to: number): number {
  if (to <= from) return 0;
  const start = Math.max(from, m.joinAt);
  const end = m.leaveAt === null ? to : Math.min(to, m.leaveAt);
  if (end <= start) return 0;
  const away = (m.absences ?? []).reduce((sum, a) => sum + Math.max(0, Math.min(end, a.to) - Math.max(start, a.from)), 0);
  return end - start - away;
}

export interface AttendanceStatus {
  late: boolean;
  early: boolean;
  lateByMs: number;
  earlyByMs: number;
}

/**
 * Late arrival: joined after the Jamaat started.
 * Early departure: left before the Jamaat's known end (not defined while the Jamaat is open-ended).
 */
export function attendanceStatus(m: Span, jamaat: Pick<Jamaat, "startAt" | "endAt">): AttendanceStatus {
  const lateByMs = Math.max(0, m.joinAt - jamaat.startAt);
  const earlyByMs =
    m.leaveAt !== null && jamaat.endAt !== null ? Math.max(0, jamaat.endAt - m.leaveAt) : 0;
  return { late: lateByMs > 0, early: earlyByMs > 0, lateByMs, earlyByMs };
}
