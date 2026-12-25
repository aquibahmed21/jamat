// A member's page: who they are, their attendance and every record that involves their money.
import { fmt, gt } from "../../guitext.ts";
import type { Jamaat, Expense, Member } from "../../model/types.ts";
import { attendanceStatus, isAwayAt, isPresentAt } from "../../domain/eligibility.ts";
import { memberStatement } from "../../domain/statement.ts";
import { telHref } from "../../domain/places.ts";
import { button } from "../../ui/button.ts";
import { el } from "../../ui/dom.ts";
import { emptyState } from "../../ui/states.ts";
import { avatar, backButton, badge, bdi, item, linkButton, list, section, stat } from "../../ui/page.ts";
import { formatDateTime, joinDot, money } from "../../utils/format.ts";
import type { ViewContext } from "../context.ts";

/** One stat tile (label over a large number), shared with Home. */
export function presenceBadges(m: Member, jamaat: Jamaat, now: number, exceptionsOnly = false): HTMLElement {
  const t = gt().members;
  const st = attendanceStatus(m, jamaat);
  const state = isPresentAt(m, now) ? badge(t.present, "ok")
    : isAwayAt(m, now) ? badge(t.away, "warn")
    : badge(m.joinAt > now ? t.notYet : t.left, "muted");
  return el("span", { class: "badges" }, exceptionsOnly && isPresentAt(m, now) ? null : state, st.late ? badge(t.late, "muted") : null, st.early ? badge(t.early, "muted") : null);
}

export function statementView(
  ctx: ViewContext, jamaat: Jamaat, member: Member, members: Member[], expenses: Expense[], remove: () => void,
): HTMLElement {
  const t = gt().statement;
  const m = gt().members;
  const c = gt().common;
  const lg = gt().ledger;
  const s = memberStatement(member.id, expenses, members);
  const status = s.balancePaise > 0 ? lg.owed : s.balancePaise < 0 ? lg.owes : lg.settled;
  const tel = telHref(member.phone);
  const stamp = (label: string, value: string) => [el("dt", { text: label }), el("dd", {}, bdi(value))];

  return el("div", { class: "stack narrow" },
    el("header", { class: "profile card" },
      backButton(c.back, () => ctx.go("#/members")),
      avatar(member.name),
      el("div", { class: "profile-name" },
        el("h2", {}, bdi(member.name)),
        presenceBadges(member, jamaat, Date.now()),
        member.phone ? el("p", { class: "muted", text: member.phone, attrs: { dir: "ltr" } }) : null),
      el("div", { class: "profile-actions" },
        tel ? linkButton(c.call, tel, "phone") : null,
        linkButton(gt().collect.action, "#/expenses/collect", "wallet")),
      el("div", { class: "profile-tools" },
        button({ label: `${c.edit}: ${member.name}`, icon: "edit", iconOnly: true, onClick: () => ctx.go(`#/members/edit/${member.id}`) }),
        button({ label: `${c.delete}: ${member.name}`, icon: "delete", iconOnly: true, onClick: remove })),
    ),
    el("div", { class: `balance card ${s.balancePaise < 0 ? "neg" : "pos"}` },
      el("p", { class: "muted small", text: joinDot(t.balance, status) }),
      el("p", { class: "money-big" }, bdi(money(Math.abs(s.balancePaise)))),
      el("dl", { class: "stats" }, stat(t.paid, money(s.paidPaise)), stat(t.share, money(s.sharePaise)), stat(t.received, money(s.receivedPaise))),
    ),
    section(m.attendance,
      el("dl", { class: "card details" },
        ...stamp(m.joinAt, formatDateTime(member.joinAt)),
        ...(member.leaveAt === null ? [] : stamp(m.leaveAt, formatDateTime(member.leaveAt))),
        ...member.absences.flatMap((a) => stamp(m.away, fmt(c.range, { start: formatDateTime(a.from), end: formatDateTime(a.to) })))),
      member.notes ? el("p", { class: "muted" }, bdi(member.notes)) : null),
    section(fmt(t.title, { name: member.name }),
      s.lines.length === 0
        ? emptyState(t.empty, undefined, "statement")
        : list([...s.lines].reverse().map((l) => item({
            id: l.expense.id, href: `#/expenses/view/${l.expense.id}`, title: l.expense.description,
            lines: [formatDateTime(l.expense.date), joinDot(
              l.paidPaise ? `${t.paid} ${money(l.paidPaise)}` : "",
              l.sharePaise ? `${t.share} ${money(l.sharePaise)}` : "",
              l.receivedPaise ? `${t.received} ${money(l.receivedPaise)}` : "")],
            trailing: [bdi(`${l.netPaise > 0 ? "+" : ""}${money(l.netPaise)}`, l.netPaise < 0 ? "amount neg" : "amount pos")],
          })))),
  );
}
