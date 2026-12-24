import type { Db } from "../../db/index.ts";
import type { BatchOp } from "../../db/backend.ts";
import { DbError } from "../../db/errors.ts";
import type { ProgrammeActivity, ProgrammeTemplate, TemplateItem } from "../../model/types.ts";
import { newId } from "../../model/id.ts";
import { validateActivity, validateTemplate, type Result } from "../../model/validate.ts";
import { nextOrder, reorderChanges, sortActivities, STANDARD_PROGRAMME, toTemplateItems, type PresetKey } from "../../domain/timetable.ts";
import { compareNames } from "../../utils/format.ts";

/** One day's timetable, in manual order. */
export async function loadProgramme(db: Db, jamaatId: string, date: string) {
  const l = await db.activities.listBy("jamaatId+date", [jamaatId, date]);
  return { items: sortActivities(l.items), malformed: l.malformed };
}

async function requireMembers(db: Db, jamaatId: string): Promise<Set<string>> {
  if (!(await db.jamaats.get(jamaatId))) throw new DbError("notFound", { store: "jamaats", id: jamaatId });
  return new Set((await db.members.listBy("jamaatId", jamaatId)).items.map((m) => m.id));
}

export async function saveActivity(db: Db, input: unknown, isNew: boolean, expectedUpdatedAt?: number): Promise<Result<ProgrammeActivity>> {
  const v = validateActivity(input);
  if (!v.ok) return v;
  const members = await requireMembers(db, v.value.jamaatId);
  if (v.value.responsibleIds.some((id) => !members.has(id))) {
    return { ok: false, issues: [{ field: "responsibleIds", code: "notAMember" }] };
  }
  let activity = v.value;
  // A new day, or a move to another day, puts the activity last on that day.
  const stored = isNew ? null : await db.activities.get(activity.id);
  if (isNew || (stored && stored.date !== activity.date)) {
    const day = (await loadProgramme(db, activity.jamaatId, activity.date)).items.filter((a) => a.id !== activity.id);
    activity = { ...activity, order: isNew ? Math.max(activity.order, nextOrder(day)) : nextOrder(day) };
  }
  if (isNew) await db.activities.add(activity);
  else await db.activities.update(activity, expectedUpdatedAt);
  return { ok: true, value: activity };
}

export async function deleteActivity(db: Db, id: string): Promise<void> {
  await db.activities.remove(id);
}

/** Persists a new display order atomically (only records whose order changed are written). */
export async function applyOrder(db: Db, before: readonly ProgrammeActivity[], ordered: readonly ProgrammeActivity[]): Promise<void> {
  const seen = new Map(before.map((a) => [a.id, a.updatedAt]));
  const changes = reorderChanges(before, ordered, Date.now());
  if (changes.length > 0) await db.batch(changes.map((c) => db.activities.updateOp(c, seen.get(c.id))));
}

/** New activities built from template items, appended after `firstOrder`. */
function addOps(db: Db, jamaatId: string, date: string, items: readonly TemplateItem[], firstOrder: number): BatchOp[] {
  const now = Date.now();
  return items.map((item, i) =>
    db.activities.addOp({ ...item, id: newId(), jamaatId, date, order: firstOrder + i, createdAt: now, updatedAt: now }));
}

/** Appends the standard activities (user-initiated); existing activities are untouched. Atomic. */
export async function addStandardProgramme(
  db: Db, jamaatId: string, titles: Record<PresetKey, string>, existing: readonly ProgrammeActivity[], date: string,
): Promise<number> {
  await requireMembers(db, jamaatId);
  const items = STANDARD_PROGRAMME.map((p) => ({
    title: titles[p.key], startMin: p.start, endMin: p.end, location: "", responsibleIds: [], notes: "",
  }));
  const ops = addOps(db, jamaatId, date, items, nextOrder(existing));
  await db.batch(ops);
  return ops.length;
}

export async function loadTemplates(db: Db, jamaatId: string) {
  const l = await db.templates.listBy("jamaatId", jamaatId);
  return { items: [...l.items].sort((a, b) => compareNames(a.name, b.name) || (a.id < b.id ? -1 : 1)), malformed: l.malformed };
}

export async function saveTemplate(db: Db, input: unknown, isNew: boolean, expectedUpdatedAt?: number): Promise<Result<ProgrammeTemplate>> {
  const v = validateTemplate(input);
  if (!v.ok) return v;
  const members = await requireMembers(db, v.value.jamaatId);
  if (v.value.items.some((i) => i.responsibleIds.some((id) => !members.has(id)))) {
    return { ok: false, issues: [{ field: "items", code: "notAMember" }] };
  }
  const others = (await db.templates.listBy("jamaatId", v.value.jamaatId)).items;
  if (others.some((t) => t.id !== v.value.id && compareNames(t.name, v.value.name) === 0)) {
    return { ok: false, issues: [{ field: "name", code: "duplicate" }] };
  }
  if (isNew) await db.templates.add(v.value);
  else await db.templates.update(v.value, expectedUpdatedAt);
  return v;
}

/** Saves a day's activities as a new named template. */
export function templateFromDay(db: Db, jamaatId: string, name: string, day: readonly ProgrammeActivity[]) {
  const now = Date.now();
  return saveTemplate(db, { id: newId(), jamaatId, name, items: toTemplateItems(day), createdAt: now, updatedAt: now }, true);
}

export async function deleteTemplate(db: Db, id: string): Promise<void> {
  await db.templates.remove(id);
}

export type ApplyMode = "append" | "replace";

/**
 * Copies a template onto a day in one transaction. "append" keeps what is there; "replace" removes the day's
 * activities first - the UI asks which before calling this on a day that already has any.
 */
export async function applyTemplate(db: Db, template: ProgrammeTemplate, date: string, mode: ApplyMode): Promise<number> {
  const current = (await loadProgramme(db, template.jamaatId, date)).items;
  const removals = mode === "replace" ? current.map((a) => db.activities.removeOp(a.id)) : [];
  const first = mode === "replace" ? 0 : nextOrder(current);
  const adds = addOps(db, template.jamaatId, date, template.items, first);
  await db.batch([...removals, ...adds]);
  return adds.length;
}
