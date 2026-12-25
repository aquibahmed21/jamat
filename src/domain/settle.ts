import { FUND } from "./ledger.ts";

export interface Transfer {
  /** Account that pays (a member id, or FUND): its balance is negative. */
  from: string;
  /** Account that receives: its balance is positive. */
  to: string;
  paise: number;
}

/**
 * Who should pay whom to bring every balance to zero. Largest debtor pays largest creditor, repeated, which needs at
 * most one payment fewer than there are unsettled accounts. Ties go to the lowest id so the advice is stable.
 */
export function suggestTransfers(balances: ReadonlyMap<string, number>): Transfer[] {
  const open = [...balances].filter(([, paise]) => paise !== 0).map(([id, paise]) => ({ id, paise }));
  const out: Transfer[] = [];
  const pick = (sign: 1 | -1) => open
    .filter((a) => a.paise * sign > 0)
    .sort((a, b) => (b.paise - a.paise) * sign || Number(a.id === FUND) - Number(b.id === FUND) || (a.id < b.id ? -1 : 1))[0];
  for (let debtor = pick(-1), creditor = pick(1); debtor && creditor; debtor = pick(-1), creditor = pick(1)) {
    const paise = Math.min(-debtor.paise, creditor.paise);
    out.push({ from: debtor.id, to: creditor.id, paise });
    debtor.paise += paise;
    creditor.paise -= paise;
  }
  return out;
}
