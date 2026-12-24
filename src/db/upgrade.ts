// Record-shape upgrades, shared by the IndexedDB migrations and by restoring an older backup file.
// Pure: takes stored records of an older schema and returns them in the current shape. Nothing is dropped.
import { allocateExpense, isAllocatable } from "../domain/allocation.ts";
import { dayKey } from "../domain/day.ts";
import type { Expense, Member } from "../model/types.ts";
import { validateExpense, validateMember } from "../model/validate.ts";

type Row = Record<string, unknown>;
export type RawData = Record<string, unknown[] | undefined>;

const isRow = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const map = (list: unknown[] | undefined, fn: (row: Row) => Row): unknown[] | undefined =>
  list?.map((v) => (isRow(v) ? fn(v) : v));
const defaults = (values: Row) => (row: Row): Row => ({ ...values, ...row });

/** v3: each activity belongs to a day. Older ones go on the first day of their Jamaat. */
function toDatedActivities(data: RawData): RawData {
  const starts = new Map<unknown, number>();
  for (const j of data.jamaats ?? []) if (isRow(j) && typeof j.startAt === "number") starts.set(j.id, j.startAt);
  return {
    ...data,
    activities: map(data.activities, (a) =>
      a.date === undefined ? { ...a, date: dayKey(starts.get(a.jamaatId) ?? (typeof a.createdAt === "number" ? a.createdAt : 0)) } : a),
  };
}

/**
 * Expenses saved without a participant list meant "everyone present". Store that list now, so later member edits can
 * never change an old split. The split is computed by the same engine, so no share or balance changes.
 */
function withStoredParticipants(expenses: unknown[] | undefined, members: unknown[] | undefined): unknown[] | undefined {
  const byJamaat = new Map<string, Member[]>();
  for (const raw of members ?? []) {
    const m = validateMember(raw);
    if (m.ok) byJamaat.set(m.value.jamaatId, [...(byJamaat.get(m.value.jamaatId) ?? []), m.value]);
  }
  return map(expenses, (row) => {
    const checked = validateExpense(row);
    if (!checked.ok) return row; // damaged records are left exactly as they are
    const e: Expense = checked.value;
    if (!isAllocatable(e.category) || e.participantIds.length > 0) return row;
    const split = allocateExpense(e, byJamaat.get(e.jamaatId) ?? []);
    // A personal treat without a list is borne by the payer alone and cannot drift.
    if (!split.ok || split.method === "personal") return row;
    return { ...row, participantIds: split.rows.map((r) => r.beneficiaryId) };
  });
}

/** v4: absences, appointment reason, visit planning, stored participants. */
function toV4(data: RawData): RawData {
  const members = map(data.members, defaults({ absences: [] }));
  return {
    ...data,
    members,
    appointments: map(data.appointments, defaults({ reason: "" })),
    mulaqaat: map(data.mulaqaat, defaults({ status: "done", followUpAt: null, followUpNote: "" })),
    expenses: withStoredParticipants(data.expenses, members),
  };
}

export function upgradeData(data: RawData, from: number): RawData {
  let out = data;
  if (from < 3) out = toDatedActivities(out);
  if (from < 4) out = toV4(out);
  return out;
}

export const UPGRADE_STEPS = { v3: toDatedActivities, v4: toV4 };
