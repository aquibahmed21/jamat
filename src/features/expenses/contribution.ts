import type { Db } from "../../db/index.ts";
import { fmt, gt } from "../../guitext.ts";
import type { Member } from "../../model/types.ts";
import { newId } from "../../model/id.ts";
import { saveExpense } from "./service.ts";

/** Records money a member handed to the accounts person: a contribution to the common fund. */
export function saveContribution(
  db: Db, jamaatId: string, member: Member, paise: number, at: number, allowSimilar = false,
) {
  const now = Date.now();
  return saveExpense(db, {
    id: newId(), jamaatId, category: "contribution", date: at,
    description: fmt(gt().collect.entry, { name: member.name }), amountPaise: paise,
    paymentSource: "member", payerId: member.id, counterpartyId: null, linkedExpenseId: null, participantIds: [],
    foodBasis: null, treatKind: null, vehicle: null, transportCost: null, mealTimes: [], periodFrom: null, periodTo: null,
    createdAt: now, updatedAt: now,
  }, true, undefined, allowSimilar);
}
