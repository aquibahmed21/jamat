// Follow-up features: upgrades, absences, per-day programme and templates, appointments, visits, statements.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as f from "./helpers.ts";
import { MemoryBackend } from "../src/db/memory.ts";
import { createDb } from "../src/db/index.ts";
import { upgradeData } from "../src/db/upgrade.ts";
import { parseBackup } from "../src/backup/parse.ts";
import { dayKey, addDays, defaultDay } from "../src/domain/day.ts";
import { allocateExpense } from "../src/domain/allocation.ts";
import { isPresentAt, presenceOverlapMs } from "../src/domain/eligibility.ts";
import { computeBalances } from "../src/domain/ledger.ts";
import { memberStatement } from "../src/domain/statement.ts";
import { nearDuplicates } from "../src/domain/expenses.ts";
import { endedNow, effectiveAmeer } from "../src/domain/ameer.ts";
import { plannedVisits, followUps } from "../src/domain/places.ts";
import { memberClashes } from "../src/domain/timetable.ts";
import { validateMember } from "../src/model/validate.ts";
import { saveJamaat, saveMember } from "../src/features/members/service.ts";
import { saveExpense } from "../src/features/expenses/service.ts";
import { saveActivity, loadProgramme, templateFromDay, loadTemplates, applyTemplate } from "../src/features/programme/service.ts";
import type { AmeerAppointment, Expense, Member, Mulaqaat, ProgrammeActivity } from "../src/model/types.ts";

const H = f.HOUR;
const at = (h: number) => f.T0 + h * H;
const member = (id: string, over: object = {}) => ({ ...f.member(), id, name: id, ...over }) as Member;
const expense = (over: object) => ({ ...f.expense(), ...over }) as Expense;

async function seeded() {
  const db = createDb(new MemoryBackend());
  await saveJamaat(db, f.jamaat(), true);
  await saveMember(db, f.member(), true);
  return db;
}

test("days: keys, arithmetic and the default day stay inside the Jamaat", () => {
  assert.equal(addDays("2030-02-28", 1), "2030-03-01");
  assert.equal(addDays("2030-01-01", -1), "2029-12-31");
  const j = { startAt: at(12), endAt: at(60) };
  assert.equal(defaultDay(j, at(-100)), dayKey(j.startAt));
  assert.equal(defaultDay(j, at(1000)), dayKey(j.endAt - 1));
  assert.equal(defaultDay(j, at(30)), dayKey(at(30)));
});

test("upgrade to v4: adds fields, stores legacy participants and changes no balance", () => {
  const strip = <T extends object>(o: T, ...keys: string[]) =>
    Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
  const old = {
    jamaats: [f.jamaat()],
    members: [member("a"), member("b"), member("c", { joinAt: at(50) })].map((m) => strip(m, "absences")),
    appointments: [strip(f.appointment(), "reason")],
    mulaqaat: [strip(f.mulaqaat(), "status", "followUpAt", "followUpNote")],
    activities: [strip(f.activity(), "date")],
    expenses: [expense({ payerId: "a", participantIds: [], date: at(1), amountPaise: 1001 })],
  };
  const before = computeBalances(old.expenses, old.members.map((m) => ({ ...m, absences: [] })) as never);
  const now = upgradeData(old, 2);
  const e = now.expenses![0] as Expense;
  assert.deepEqual(e.participantIds, ["a", "b"]); // c had not joined yet
  assert.deepEqual(computeBalances([e], now.members as Member[]), before);
  assert.equal((now.activities![0] as ProgrammeActivity).date, dayKey(f.T0));
  assert.deepEqual((now.members![0] as Member).absences, []);
  assert.equal((now.appointments![0] as AmeerAppointment).reason, "");
  assert.equal((now.mulaqaat![0] as Mulaqaat).status, "done");
  assert.equal(old.expenses[0]!.participantIds.length, 0, "the input is not mutated");
  assert.deepEqual(upgradeData(now, 4), now);
});

test("an older backup with an allocations section still imports, upgraded", () => {
  const { absences: _a, ...m } = f.member();
  const { date: _d, ...act } = f.activity();
  const r = parseBackup(JSON.stringify({
    app: "jamat", format: 1, schemaVersion: 2, exportedAt: f.T0,
    data: { jamaats: [f.jamaat()], members: [m], activities: [act], allocations: [] },
  }));
  assert.ok(r.ok);
  assert.deepEqual(r.backup.records.members[0]!.absences, []);
  assert.equal(r.backup.records.activities[0]!.date, dayKey(f.T0));
  assert.deepEqual(r.backup.records.templates, []);
});

test("absences: half-open, back-to-back allowed, overlap and outside the stay refused", () => {
  const m = member("a", { leaveAt: at(100), absences: [{ from: at(10), to: at(20) }, { from: at(20), to: at(30) }] });
  assert.ok(validateMember(m).ok);
  for (const [h, present] of [[9, true], [10, false], [20, false], [30, true]] as const) assert.equal(isPresentAt(m, at(h)), present, `${h}h`);
  assert.equal(presenceOverlapMs(m, at(0), at(40)), 20 * H);
  const codes = (absences: object[]) => { const r = validateMember({ ...m, absences }); return r.ok ? [] : r.issues.map((i) => i.code); };
  assert.ok(codes([{ from: at(10), to: at(20) }, { from: at(19), to: at(25) }]).includes("overlap"));
  assert.ok(codes([{ from: at(90), to: at(101) }]).includes("outOfRange"));
  assert.notDeepEqual(codes([{ from: at(10), to: at(10) }]), []);
});

test("absences: a missed meal and a long absence change the split; nobody present is an error", () => {
  const away = member("b", { absences: [{ from: at(10), to: at(20) }] });
  const members = [member("a"), away];
  const meal = allocateExpense(expense({ category: "food", foodBasis: "meal", mealTimes: [at(12), at(24)], amountPaise: 9000, participantIds: ["a", "b"] }), members);
  assert.ok(meal.ok);
  assert.deepEqual(meal.rows.map((r) => [r.beneficiaryId, r.amountPaise]), [["a", 6000], ["b", 3000]]);
  const stay = allocateExpense(expense({ category: "food", foodBasis: "duration", periodFrom: at(0), periodTo: at(40), amountPaise: 7000, participantIds: ["a", "b"] }), members);
  assert.ok(stay.ok);
  assert.deepEqual(stay.rows.map((r) => r.amountPaise), [4000, 3000]);
  const none = allocateExpense(expense({ date: at(12), participantIds: [] }), [away]);
  assert.equal(none.ok, false);
});

test("near duplicates: same payer, category and amount, close in time or wording", () => {
  const e = expense({ id: "new", date: at(100), description: "Vegetables" });
  const ids = nearDuplicates(e, [
    e,
    expense({ id: "soon", date: at(101), description: "x" }),
    expense({ id: "same-words", date: at(0), description: "vegetables" }),
    expense({ id: "far", date: at(0), description: "Gas" }),
    expense({ id: "amount", date: at(100), amountPaise: 1 }),
  ]).map((o) => o.id);
  assert.deepEqual(ids, ["soon", "same-words"]);
});

test("saving a similar expense asks first, and saves when allowed", async () => {
  const db = await seeded();
  assert.ok((await saveExpense(db, f.expense(), true)).ok);
  const second = { ...f.expense(), id: "e2", date: f.T0 + H / 2 };
  const asked = await saveExpense(db, second, true);
  assert.ok(!asked.ok && asked.issues[0]!.code === "possibleDuplicate");
  assert.ok((await saveExpense(db, second, true, undefined, true)).ok);
});

test("a stale edit is refused inside the write, and the batch writes nothing", async () => {
  const db = await seeded();
  const stored = (await db.members.get("m1"))!;
  await db.members.update({ ...stored, name: "Other tab", updatedAt: stored.updatedAt + 1 }, stored.updatedAt);
  await assert.rejects(db.batch([
    db.places.addOp(f.place() as never),
    db.members.updateOp({ ...stored, name: "Stale" }, stored.updatedAt),
  ]), { code: "conflict" });
  assert.equal((await db.members.get("m1"))!.name, "Other tab");
  assert.equal(await db.places.get("pl1"), null);
});

test("programme: each day has its own order; templates append or replace", async () => {
  const db = await seeded();
  const add = (id: string, date: string, order: number) =>
    saveActivity(db, { ...f.activity(), id, title: id, date, order, responsibleIds: ["m1"] }, true);
  await add("a", "2030-01-01", 0);
  await add("b", "2030-01-01", 1);
  await add("c", "2030-01-02", 0);
  const titles = async (date: string) => (await loadProgramme(db, "j1", date)).items.map((a) => a.title);
  assert.deepEqual(await titles("2030-01-02"), ["c"]);

  const day = (await loadProgramme(db, "j1", "2030-01-01")).items;
  assert.ok((await templateFromDay(db, "j1", "Weekday", day)).ok);
  const again = await templateFromDay(db, "j1", "weekday", day);
  assert.ok(!again.ok && again.issues[0]!.code === "duplicate");
  const template = (await loadTemplates(db, "j1")).items[0]!;

  await applyTemplate(db, template, "2030-01-02", "append");
  assert.deepEqual(await titles("2030-01-02"), ["c", "a", "b"]);
  await applyTemplate(db, template, "2030-01-02", "replace");
  assert.deepEqual(await titles("2030-01-02"), ["a", "b"]);
  assert.deepEqual(await titles("2030-01-01"), ["a", "b"]);
});

test("responsibility clashes name the member booked twice", () => {
  const act = (id: string, startMin: number, endMin: number, responsibleIds: string[]) =>
    ({ ...f.activity(), id, startMin, endMin, responsibleIds }) as ProgrammeActivity;
  const clashes = memberClashes([act("a", 0, 60, ["m1", "m2"]), act("b", 30, 90, ["m1"]), act("c", 90, 100, ["m1"])]);
  assert.deepEqual(clashes.map((c) => [c.a, c.b, c.memberId]), [["a", "b", "m1"]]);
});

test("end now: only a running temporary appointment, across midnight, history kept", () => {
  const temp = { ...f.appointment(), id: "t", memberId: "m2", kind: "temporary", startAt: at(22), endAt: at(30) } as AmeerAppointment;
  assert.equal(endedNow(temp, at(20)), null); // future
  assert.equal(endedNow(temp, at(30)), null); // already over
  assert.equal(endedNow(f.appointment() as AmeerAppointment, at(5)), null); // permanent
  const ended = endedNow(temp, at(25))!;
  assert.equal(ended.endAt, at(25));
  const list = [f.appointment() as AmeerAppointment, ended];
  assert.equal(effectiveAmeer(list, at(24))!.memberId, "m2");
  assert.equal(effectiveAmeer(list, at(25))!.memberId, "m1");
});

test("visits: planned ones soonest first; follow-ups only from done visits", () => {
  const v = (id: string, over: object) => ({ ...f.mulaqaat(), id, ...over }) as Mulaqaat;
  const all = [v("late", { status: "planned", at: at(9) }), v("soon", { status: "planned", at: at(1) }),
    v("done", { followUpAt: at(5) }), v("quiet", {})];
  assert.deepEqual(plannedVisits(all).map((m) => m.id), ["soon", "late"]);
  assert.deepEqual(followUps(all).map((m) => m.id), ["done"]);
});

test("member statement adds up to the ledger balance", () => {
  const members = [member("a"), member("b"), member("c")];
  const list = [
    expense({ id: "x1", payerId: "a", participantIds: ["a", "b", "c"], amountPaise: 10000 }),
    expense({ id: "x2", category: "contribution", payerId: "b", participantIds: [], amountPaise: 5000 }),
    expense({ id: "x3", category: "settlement", payerId: "c", counterpartyId: "a", participantIds: [], amountPaise: 1000 }),
  ];
  const balances = computeBalances(list, members);
  for (const m of members) {
    const s = memberStatement(m.id, list, members);
    assert.equal(s.balancePaise, balances.get(m.id) ?? 0, m.id);
    assert.equal(s.paidPaise - s.sharePaise - s.receivedPaise, s.balancePaise, m.id);
  }
});
