import { fmt, gt } from "../../guitext.ts";
import type { Expense, Member } from "../../model/types.ts";
import { memberStatement } from "../../domain/statement.ts";
import { el } from "../../ui/dom.ts";
import { emptyState } from "../../ui/states.ts";
import { backButton, bdi, cell, pageHead } from "../../ui/page.ts";
import { finishTable } from "../../ui/table.ts";
import { formatDateTime, money } from "../../utils/format.ts";
import type { ViewContext } from "../context.ts";

/** One stat tile (label over a large number), shared with Home. */
export function stat(label: string, value: string): HTMLElement {
  return el("div", { class: "stat" }, el("dt", { text: label }), el("dd", {}, bdi(value)));
}

export function statementView(ctx: ViewContext, member: Member, members: Member[], expenses: Expense[]): HTMLElement {
  const t = gt().statement;
  const lg = gt().ledger;
  const s = memberStatement(member.id, expenses, members);
  const status = s.balancePaise > 0 ? lg.owed : s.balancePaise < 0 ? lg.owes : lg.settled;
  const table = el("table", { class: "table" },
    el("thead", {}, el("tr", {},
      cell("th", t.record), cell("th", t.paid, "num"), cell("th", t.share, "num"), cell("th", t.received, "num"), cell("th", t.net, "num"))),
    el("tbody", {}, ...s.lines.map((l) => el("tr", {},
      el("th", {},
        el("a", { attrs: { href: `#/expenses/view/${l.expense.id}` } }, bdi(l.expense.description)),
        el("div", { class: "muted small", text: formatDateTime(l.expense.date) })),
      cell("td", money(l.paidPaise), "num"), cell("td", money(l.sharePaise), "num"),
      cell("td", money(l.receivedPaise), "num"), cell("td", money(l.netPaise), "num")))),
    el("tfoot", {}, el("tr", {},
      cell("th", lg.total), cell("td", money(s.paidPaise), "num"), cell("td", money(s.sharePaise), "num"),
      cell("td", money(s.receivedPaise), "num"), cell("td", money(s.balancePaise), "num"))),
  );
  return el("div", { class: "stack" },
    pageHead(fmt(t.title, { name: member.name }), status, backButton(gt().common.back, () => ctx.go("#/members"))),
    el("dl", { class: "stats" },
      stat(t.paid, money(s.paidPaise)), stat(t.share, money(s.sharePaise)),
      stat(t.received, money(s.receivedPaise)), stat(t.balance, money(s.balancePaise))),
    s.lines.length === 0
      ? emptyState(t.empty, undefined, "statement")
      : el("div", { class: "card scroll" }, finishTable(table, fmt(t.title, { name: member.name }))),
  );
}
