import type { AmeerAppointment, Expense, Jamaat } from "../model/types.ts";
import { effectiveAmeer } from "./ameer.ts";

// The common money pot: members hand their amount to whoever keeps the accounts, shared costs are paid from it.
// Nothing is stored for it - it is the ledger's fund account seen from the holder's side.

export interface FundStatus {
  /** Money members have handed in. */
  collectedPaise: number;
  /** Money that left the pot (collected - cash). */
  spentPaise: number;
  /** Money the holder should have in hand; negative when the holder has paid more than was collected. */
  cashPaise: number;
  /** Handed in, per member. */
  givenBy: Map<string, number>;
}

export function fundStatus(expenses: readonly Expense[]): FundStatus {
  let cash = 0;
  let collected = 0;
  const givenBy = new Map<string, number>();
  for (const e of expenses) {
    const transfer = e.category === "contribution" || e.category === "advance";
    if (transfer && e.payerId !== null && e.counterpartyId === null) {
      collected += e.amountPaise;
      givenBy.set(e.payerId, (givenBy.get(e.payerId) ?? 0) + e.amountPaise);
    }
    // In: anything paid to the fund. Out: anything the fund paid.
    if (e.payerId === null) cash -= e.amountPaise;
    else if (transfer || e.category === "refund" || e.category === "reimbursement") {
      if (e.counterpartyId === null) cash += e.amountPaise;
    }
  }
  return { collectedPaise: collected, spentPaise: collected - cash, cashPaise: cash, givenBy };
}

/** Who keeps the money: the chosen member, otherwise the Ameer in effect. */
export function fundHolderId(jamaat: Jamaat, appointments: readonly AmeerAppointment[], at: number): string | null {
  return jamaat.treasurerId ?? effectiveAmeer(appointments, at)?.memberId ?? null;
}
