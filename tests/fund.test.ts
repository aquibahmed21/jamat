import { test } from "node:test";
import assert from "node:assert/strict";
import { createDb } from "../src/db/index.ts";
import { MemoryBackend } from "../src/db/memory.ts";
import { DbError } from "../src/db/errors.ts";
import { fundHolderId, fundStatus } from "../src/domain/fund.ts";
import { computeBalances, FUND, findProblems } from "../src/domain/ledger.ts";
import { suggestTransfers } from "../src/domain/settle.ts";
import { saveContribution } from "../src/features/expenses/contribution.ts";
import { saveExpense } from "../src/features/expenses/service.ts";
import { deleteMember, saveJamaat } from "../src/features/members/service.ts";
import { validateJamaat } from "../src/model/validate.ts";
import type { AmeerAppointment, Member } from "../src/model/types.ts";
import * as f from "./helpers.ts";

const members = ["a", "b"].map((id) => ({ ...f.member(), id, name: `M ${id}` })) as Member[];

async function setup() {
  const db = createDb(new MemoryBackend());
  await db.jamaats.add(f.jamaat());
  for (const m of members) await db.members.add(m);
  return db;
}
const all = async (db: ReturnType<typeof createDb>) => (await db.expenses.listBy("jamaatId", "j1")).items;

test("jamaat saved before the money holder existed loads with none chosen", () => {
  const { treasurerId: _, ...old } = f.jamaat();
  const v = validateJamaat(old);
  assert.equal(v.ok && v.value.treasurerId, null);
});

test("money holder is the chosen member, otherwise the Ameer in effect", () => {
  const appts = [{ ...f.appointment(), memberId: "a" }] as AmeerAppointment[];
  assert.equal(fundHolderId(f.jamaat(), appts, f.T0), "a");
  assert.equal(fundHolderId({ ...f.jamaat(), treasurerId: "b" }, appts, f.T0), "b");
  assert.equal(fundHolderId(f.jamaat(), [], f.T0), null);
});

test("holder must be a member, and cannot be deleted while holding the money", async () => {
  const db = await setup();
  const j = f.jamaat();
  const bad = await saveJamaat(db, { ...j, treasurerId: "zz" }, false, j.updatedAt);
  assert.equal(!bad.ok && bad.issues[0]?.field, "treasurerId");
  assert.ok((await saveJamaat(db, { ...j, treasurerId: "b" }, false, j.updatedAt)).ok);
  await assert.rejects(deleteMember(db, "b"), (e) => e instanceof DbError && e.code === "inUse");
});

test("collected money, spending from it, and returning the rest to members", async () => {
  const db = await setup();
  const [a, b] = members as [Member, Member];
  assert.ok((await saveContribution(db, "j1", a, 100_000, f.T0)).ok);
  assert.ok((await saveContribution(db, "j1", b, 60_000, f.T0)).ok);
  assert.ok((await saveExpense(db, {
    ...f.expense(), id: "cost", amountPaise: 40_000, paymentSource: "jamaat", payerId: null, participantIds: ["a", "b"],
  }, true)).ok);

  let fund = fundStatus(await all(db));
  assert.deepEqual([fund.collectedPaise, fund.spentPaise, fund.cashPaise], [160_000, 40_000, 120_000]);
  assert.equal(fund.givenBy.get("b"), 60_000);

  const transfers = suggestTransfers(computeBalances(await all(db), members));
  assert.deepEqual(transfers, [{ from: FUND, to: "a", paise: 80_000 }, { from: FUND, to: "b", paise: 40_000 }]);
  for (const [i, x] of transfers.entries()) {
    const r = await saveExpense(db, {
      ...f.expense(), id: `back${i}`, category: "settlement", description: "Returned", amountPaise: x.paise,
      paymentSource: "jamaat", payerId: null, counterpartyId: x.to, participantIds: [],
    }, true, undefined, true);
    assert.ok(r.ok);
  }
  fund = fundStatus(await all(db));
  assert.equal(fund.cashPaise, 0);
  assert.deepEqual([...computeBalances(await all(db), members).values()], [0, 0, 0]);
  assert.deepEqual(findProblems(await all(db), members), []);

  const again = await saveExpense(db, {
    ...f.expense(), id: "extra", category: "settlement", description: "Returned twice", amountPaise: 1,
    paymentSource: "jamaat", payerId: null, counterpartyId: "a", participantIds: [],
  }, true, undefined, true);
  assert.equal(!again.ok && again.issues[0]?.code, "overSettle");
});
