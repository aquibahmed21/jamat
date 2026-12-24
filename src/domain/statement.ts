import type { Expense, Member } from "../model/types.ts";
import { chronological, entriesFor } from "./ledger.ts";
import { isTransfer } from "./expenses.ts";

export interface StatementLine {
  expense: Expense;
  /** Cash this member put in (paid a cost, or paid money across). */
  paidPaise: number;
  /** Their share of a shared cost. */
  sharePaise: number;
  /** Money they received in a transfer. */
  receivedPaise: number;
  /** paid - share - received: positive means the group owes them for this record. */
  netPaise: number;
}

export interface Statement {
  lines: StatementLine[];
  paidPaise: number;
  sharePaise: number;
  receivedPaise: number;
  /** Same number as the ledger balance: positive = is owed, negative = owes. */
  balancePaise: number;
}

/** One member's view of the ledger, built only from the ledger's own entries (no second set of rules). */
export function memberStatement(memberId: string, expenses: readonly Expense[], members: readonly Member[]): Statement {
  const out: Statement = { lines: [], paidPaise: 0, sharePaise: 0, receivedPaise: 0, balancePaise: 0 };
  for (const expense of [...expenses].sort(chronological)) {
    const mine = (entriesFor(expense, members) ?? []).filter((e) => e.account === memberId);
    if (mine.length === 0) continue;
    const paid = mine.reduce((s, e) => s + Math.max(0, e.delta), 0);
    const taken = mine.reduce((s, e) => s + Math.max(0, -e.delta), 0);
    const transfer = isTransfer(expense.category);
    const line: StatementLine = {
      expense, paidPaise: paid, sharePaise: transfer ? 0 : taken, receivedPaise: transfer ? taken : 0, netPaise: paid - taken,
    };
    out.lines.push(line);
    out.paidPaise += line.paidPaise;
    out.sharePaise += line.sharePaise;
    out.receivedPaise += line.receivedPaise;
    out.balancePaise += line.netPaise;
  }
  return out;
}
