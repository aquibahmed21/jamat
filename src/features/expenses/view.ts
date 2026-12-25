import { getDb, type Db } from "../../db/index.ts";
import { fmt, gt } from "../../guitext.ts";
import {
  EXPENSE_CATEGORIES, FOOD_BASES, PAYMENT_SOURCES, TRANSPORT_COSTS, TREAT_KINDS, VEHICLE_TYPES,
  type AuditEntry, type Expense, type ExpenseCategory, type Jamaat, type Member,
} from "../../model/types.ts";
import { newId } from "../../model/id.ts";
import { isTransfer } from "../../domain/expenses.ts";
import { paiseToInput, parseRupees } from "../../domain/money.ts";
import { button } from "../../ui/button.ts";
import { formatDateTime, fromInputValue, toInputValue } from "../../ui/datetime.ts";
import { alertDialog, confirmDialog } from "../../ui/dialog.ts";
import { el } from "../../ui/dom.ts";
import { editor } from "../../ui/editor.ts";
import { errorText } from "../../ui/errors.ts";
import { checkGroup, chipField, field, selectField, setOptions } from "../../ui/form.ts";
import { timeList } from "../../ui/timelist.ts";
import { allocateExpense, isAllocatable, type AllocationResult } from "../../domain/allocation.ts";
import { emptyState } from "../../ui/states.ts";
import { listMembers, loadJamaat } from "../members/service.ts";
import type { ViewContext } from "../context.ts";
import { actionButton, addButton, avatar, backButton, bdi, item, list as list_, notFound, onAction, pageHead, searchList, section, cell, stat, tile } from "../../ui/page.ts";
import type { IconName } from "../../ui/icons.ts";
import { addDays, dayKey } from "../../domain/day.ts";
import { suggestTransfers } from "../../domain/settle.ts";
import { formatDay, joinDot, money } from "../../utils/format.ts";
import { advanceRemaining, computeBalances, FUND, findProblems, reimbursable, reimbursementRemaining } from "../../domain/ledger.ts";
import { deleteExpense, loadAudit, saveExpense } from "./service.ts";
import { collectView, fundCard } from "./collect.ts";
import { fundStatus } from "../../domain/fund.ts";
import { notify } from "../../ui/toast.ts";
import { finishTable } from "../../ui/table.ts";

const LIST = "#/expenses";

export async function renderExpenses(ctx: ViewContext): Promise<HTMLElement> {
  const t = gt().expenses;
  const db = await getDb();
  const { jamaat } = await loadJamaat(db);
  if (!jamaat) {
    const box = emptyState(t.noJamaatTitle, t.noJamaatHint, "expenses");
    box.append(button({ label: t.goMembers, onClick: () => ctx.go("#/members") }));
    return box;
  }
  const [members, expenses] = await Promise.all([
    listMembers(db, jamaat.id),
    db.expenses.listBy("jamaatId", jamaat.id),
  ]);
  const [section, id] = ctx.rest;
  const current = expenses.items.find((e) => e.id === id) ?? null;
  if (section === "collect") {
    const appointments = await db.appointments.listBy("jamaatId", jamaat.id);
    return collectView(ctx, db, jamaat, members.items, appointments.items, expenses.items, LIST);
  }
  if (section === "balances") return balances(ctx, db, jamaat, members.items, expenses.items);
  if (section === "history") return history(ctx, db, expenses.items);
  if (section === "new") return expenseForm(ctx, db, jamaat, members.items, expenses.items, null);
  if (section === "edit") return current ? expenseForm(ctx, db, jamaat, members.items, expenses.items, current) : notFound();
  if (section === "view") {
    return current ? detail(ctx, db, members.items, expenses.items, current, (await loadAudit(db, current.id)).items) : notFound();
  }
  return list(ctx, members.items, expenses.items);
}

function payerName(e: Expense, members: readonly Member[]): string {
  const t = gt().expenses;
  if (e.payerId === null) return t.paidByFund;
  return fmt(t.paidBy, { name: members.find((m) => m.id === e.payerId)?.name ?? "" });
}

async function confirmRemove(db: Db, e: Expense): Promise<boolean> {
  const t = gt().expenses;
  const ok = await confirmDialog({
    title: t.deleteTitle,
    message: fmt(t.deleteText, { description: e.description }),
    confirmLabel: gt().common.delete,
    destructive: true,
  });
  if (!ok) return false;
  try {
    await deleteExpense(db, e.id);
    notify(gt().common.deleted);
    return true;
  } catch (err) {
    await alertDialog(t.cannotDelete, errorText(err));
    return false;
  }
}

const CATEGORY_LOOK: Record<ExpenseCategory, [IconName, number]> = {
  food: ["food", 2], general: ["expenses", 0], transport: ["car", 3], misc: ["more", 5], treat: ["gift", 4],
  contribution: ["wallet", 0], advance: ["wallet", 1], reimbursement: ["swap", 3], settlement: ["swap", 0], refund: ["swap", 4],
};
const categoryTile = (c: ExpenseCategory) => tile(...CATEGORY_LOOK[c]);

function list(ctx: ViewContext, members: Member[], expenses: Expense[]): HTMLElement {
  const t = gt().expenses;
  const c = gt().common;
  const sorted = [...expenses].sort((a, b) => b.date - a.date || (a.id < b.id ? -1 : 1));
  const today = dayKey(Date.now());
  const heading = (day: string) => (day === today ? c.today : day === addDays(today, -1) ? c.yesterday : formatDay(day));
  const shared = (list: Expense[]) => list.filter((e) => isAllocatable(e.category)).reduce((sum, e) => sum + e.amountPaise, 0);

  const days = new Map<string, Expense[]>();
  for (const e of sorted) days.set(dayKey(e.date), [...(days.get(dayKey(e.date)) ?? []), e]);
  const used = EXPENSE_CATEGORIES.filter((k) => sorted.some((e) => e.category === k));

  return el("div", { class: "stack narrow" },
    pageHead(t.title, null,
      button({ label: gt().ledger.balances, icon: "wallet", onClick: () => ctx.go(`${LIST}/balances`) }),
      button({ label: gt().ledger.history, icon: "history", iconOnly: true, onClick: () => ctx.go(`${LIST}/history`) }),
      addButton(t.add, () => ctx.go(`${LIST}/new`)),
    ),
    collectButton(ctx, expenses, shared(sorted)),
    sorted.length === 0
      ? emptyState(t.emptyTitle, t.emptyHint, "expenses")
      : el("div", { class: "stack" },
          searchList({
            label: t.search,
            filters: used.length > 1 ? used.map((k) => ({ value: k, label: t.categories[k] })) : [],
            groups: [...days].map(([day, rows]) => ({
              title: heading(day),
              note: shared(rows) > 0 ? money(shared(rows)) : "",
              rows: rows.map((e) => ({
                text: `${e.description} ${payerName(e, members)} ${t.categories[e.category]}`,
                tags: [e.category],
                node: item({
                  id: e.id, href: `${LIST}/view/${e.id}`, leading: categoryTile(e.category), title: e.description,
                  lines: [joinDot(t.categories[e.category], payerName(e, members))],
                  trailing: [bdi(money(e.amountPaise), "amount")],
                }),
              })),
            })),
          })),
  );
}

/** The common pot, with the way into recording what members handed over. */
function collectButton(ctx: ViewContext, expenses: Expense[], sharedPaise: number): HTMLElement {
  return fundCard(expenses, null, stat(gt().expenses.spent, money(sharedPaise)), button({ label: gt().collect.action, icon: "wallet", onClick: () => ctx.go(`${LIST}/collect`) }));
}

function detail(ctx: ViewContext, db: Db, members: Member[], all: Expense[], e: Expense, log: AuditEntry[]): HTMLElement {
  const t = gt().expenses;
  const c = gt().common;
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "";
  const rows: [string, string][] = [
    [t.category, t.categories[e.category]],
    [t.date, formatDateTime(e.date)],
    [t.source, t.sources[e.paymentSource]],
  ];
  if (e.payerId) rows.push([t.payer, name(e.payerId)]);
  if (isTransfer(e.category) && e.category !== "contribution" && e.category !== "advance") {
    rows.push([t.counterparty, e.counterpartyId ? name(e.counterpartyId) : t.fundOption]);
  }
  if (e.foodBasis) rows.push([t.foodBasis, t.foodBases[e.foodBasis]]);
  if (e.treatKind) rows.push([t.treatKind, t.treatKinds[e.treatKind]]);
  if (e.vehicle) rows.push([t.vehicle, t.vehicles[e.vehicle]]);
  if (e.transportCost) rows.push([t.transportCost, t.transportCosts[e.transportCost]]);
  const lg = gt().ledger;
  const linked = e.linkedExpenseId ? all.find((x) => x.id === e.linkedExpenseId) : undefined;
  const status = progress(e, all, members);

  return el("div", { class: "stack narrow" },
    el("header", { class: "card amount-hero" },
      backButton(t.back, () => ctx.go(LIST)),
      categoryTile(e.category),
      el("h2", {}, bdi(e.description)),
      el("p", { class: "money-big" }, bdi(money(e.amountPaise))),
      status ? el("p", { class: "badge badge-muted", text: status }) : null,
      el("div", { class: "actions center" },
        button({ label: c.edit, icon: "edit", onClick: () => ctx.go(`${LIST}/edit/${e.id}`) }),
        button({
          label: c.delete, icon: "delete", variant: "ghost",
          onClick: async () => { if (await confirmRemove(db, e)) ctx.go(LIST); },
        })),
    ),
    el("dl", { class: "card details" }, ...rows.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", {}, bdi(v))])),
    linked ? el("p", {}, el("a", { text: fmt(c.labeled, { label: lg.linkedTo, value: linked.description }), attrs: { href: `${LIST}/view/${linked.id}` } })) : null,
    isAllocatable(e.category) ? breakdown(e, members) : null,
    auditList(log),
  );
}

function expenseForm(ctx: ViewContext, db: Db, jamaat: Jamaat, members: Member[], all: Expense[], current: Expense | null): HTMLElement {
  const t = gt().expenses;
  const memberOptions = members.map((m) => ({ value: m.id, label: m.name }));
  const fields = {
    amountPaise: field({
      label: t.amount, required: true, hint: t.amountHint, inputMode: "decimal", value: current ? paiseToInput(current.amountPaise) : "",
    }),
    description: field({ label: t.description, required: true, value: current?.description ?? "" }),
    category: chipField({
      label: t.category, required: true, value: current?.category ?? "general",
      options: EXPENSE_CATEGORIES.map((k) => ({ value: k, label: t.categories[k] })),
    }),
    date: field({ label: t.date, type: "datetime-local", required: true, value: toInputValue(current?.date ?? Date.now()) }),
    foodBasis: chipField({
      label: t.foodBasis, required: true, value: current?.foodBasis ?? "meal",
      options: FOOD_BASES.map((k) => ({ value: k, label: t.foodBases[k] })),
    }),
    treatKind: chipField({
      label: t.treatKind, required: true, value: current?.treatKind ?? "personal",
      options: TREAT_KINDS.map((k) => ({ value: k, label: t.treatKinds[k] })),
    }),
    vehicle: selectField({
      label: t.vehicle, value: current?.vehicle ?? "",
      options: [{ value: "", label: t.notSpecified }, ...VEHICLE_TYPES.map((k) => ({ value: k, label: t.vehicles[k] }))],
    }),
    transportCost: selectField({
      label: t.transportCost, value: current?.transportCost ?? "",
      options: [{ value: "", label: t.notSpecified }, ...TRANSPORT_COSTS.map((k) => ({ value: k, label: t.transportCosts[k] }))],
    }),
    paymentSource: chipField({
      label: t.source, required: true,
      // Money collected on joining is normally what pays for shared costs.
      value: current?.paymentSource ?? (fundStatus(all).cashPaise > 0 ? "jamaat" : "member"),
      options: PAYMENT_SOURCES.map((k) => ({ value: k, label: t.sources[k] })),
    }),
    payerId: selectField({ label: t.payer, required: true, value: current?.payerId ?? members[0]?.id, options: memberOptions }),
    counterpartyId: selectField({
      label: t.counterparty, value: current?.counterpartyId ?? "",
      options: [{ value: "", label: t.fundOption }, ...memberOptions],
    }),
    linkedExpenseId: selectField({ label: t.category, value: current?.linkedExpenseId ?? "", options: [] }),
    mealTimes: timeList({ label: t.meals, hint: t.mealsHint, initial: current?.mealTimes }),
    periodFrom: field({ label: t.periodFrom, type: "datetime-local", required: true, value: current?.periodFrom == null ? "" : toInputValue(current.periodFrom) }),
    periodTo: field({ label: t.periodTo, type: "datetime-local", required: true, value: current?.periodTo == null ? "" : toInputValue(current.periodTo) }),
    participantIds: checkGroup({ label: t.participants, hint: t.participantsHint, options: memberOptions, selected: current?.participantIds }),
  };

  const lg = gt().ledger;
  let linkCategory: ExpenseCategory | null = null;
  /** Records a refund/reimbursement can point at, with what is still open on each. */
  const linkChoices = (cat: ExpenseCategory) => {
    const keep = current?.linkedExpenseId;
    const out: { rec: Expense; left: number }[] = [];
    for (const x of all) {
      if (x.id === current?.id) continue;
      const left = cat === "refund" && x.category === "advance" ? advanceRemaining(x, all)
        : cat === "reimbursement" ? reimbursementRemaining(x, all, members) : null;
      if (left !== null && (left > 0 || x.id === keep)) out.push({ rec: x, left });
    }
    return out;
  };
  const relabelLink = (cat: ExpenseCategory) => {
    const label = fields.linkedExpenseId.root.querySelector("label");
    if (label) label.textContent = `${cat === "refund" ? lg.linkRefund : lg.linkReimbursement} (${gt().common.required})`;
    setOptions(fields.linkedExpenseId.input, [
      { value: "", label: lg.linkNone },
      ...linkChoices(cat).map((c) => ({ value: c.rec.id, label: joinDot(c.rec.description, `${money(c.left)} ${lg.remaining}`) })),
    ], fields.linkedExpenseId.input.value || current?.linkedExpenseId || "");
  };
  const onLink = () => {
    const cat = fields.category.input.value as ExpenseCategory;
    const target = all.find((x) => x.id === fields.linkedExpenseId.input.value);
    if (!target) return;
    fields.counterpartyId.input.value = target.payerId ?? "";
    if (cat === "refund") {
      fields.paymentSource.input.value = target.counterpartyId === null ? "jamaat" : "member";
      if (target.counterpartyId !== null) fields.payerId.input.value = target.counterpartyId;
    }
    const left = linkChoices(cat).find((c) => c.rec.id === target.id)?.left;
    if (left && fields.amountPaise.input.value.trim() === "") fields.amountPaise.input.value = paiseToInput(left);
    sync();
  };
  const sync = () => {
    const cat = fields.category.input.value as ExpenseCategory;
    const transfer = isTransfer(cat);
    // Money handed in always comes from a member, so there is no payment source to choose.
    const memberOnly = cat === "contribution" || cat === "advance";
    if (memberOnly) fields.paymentSource.input.value = "member";
    fields.paymentSource.root.hidden = memberOnly;
    const food = cat === "food";
    fields.foodBasis.root.hidden = !food;
    fields.mealTimes.root.hidden = !(food && fields.foodBasis.input.value === "meal");
    fields.periodFrom.root.hidden = !(food && fields.foodBasis.input.value === "duration");
    fields.periodTo.root.hidden = fields.periodFrom.root.hidden;
    fields.treatKind.root.hidden = cat !== "treat";
    fields.vehicle.root.hidden = cat !== "transport";
    fields.transportCost.root.hidden = cat !== "transport";
    fields.counterpartyId.root.hidden = !transfer;
    fields.participantIds.root.hidden = transfer;
    const linked = cat === "refund" || cat === "reimbursement";
    if (cat !== linkCategory) {
      linkCategory = cat;
      if (linked) relabelLink(cat);
    }
    fields.linkedExpenseId.root.hidden = !linked;
    fields.payerId.root.hidden = fields.paymentSource.input.value !== "member";
  };
  fields.category.input.addEventListener("change", sync);
  fields.paymentSource.input.addEventListener("change", sync);
  fields.foodBasis.input.addEventListener("change", sync);
  fields.linkedExpenseId.input.addEventListener("change", onLink);
  sync();

  fields.amountPaise.root.classList.add("field-amount", "wide");
  fields.description.root.classList.add("wide");

  const id = current?.id ?? newId();
  const createdAt = current?.createdAt ?? Date.now();
  const shown = (f: { root: HTMLElement }) => !f.root.hidden;
  return editor({
    title: current ? t.edit : t.add,
    fields, back: LIST, go: ctx.go,
    build: () => ({
      id, jamaatId: jamaat.id,
      category: fields.category.input.value,
      date: fromInputValue(fields.date.input.value),
      description: fields.description.input.value,
      amountPaise: parseRupees(fields.amountPaise.input.value),
      paymentSource: fields.paymentSource.input.value,
      payerId: shown(fields.payerId) ? fields.payerId.input.value || null : null,
      counterpartyId: shown(fields.counterpartyId) ? fields.counterpartyId.input.value || null : null,
      linkedExpenseId: shown(fields.linkedExpenseId) ? fields.linkedExpenseId.input.value || null : null,
      participantIds: shown(fields.participantIds) ? fields.participantIds.values() : [],
      foodBasis: shown(fields.foodBasis) ? fields.foodBasis.input.value : null,
      treatKind: shown(fields.treatKind) ? fields.treatKind.input.value : null,
      vehicle: shown(fields.vehicle) ? fields.vehicle.input.value || null : null,
      transportCost: shown(fields.transportCost) ? fields.transportCost.input.value || null : null,
      mealTimes: shown(fields.mealTimes) ? fields.mealTimes.values() : [],
      periodFrom: shown(fields.periodFrom) ? fromInputValue(fields.periodFrom.input.value) : null,
      periodTo: shown(fields.periodTo) ? fromInputValue(fields.periodTo.input.value) : null,
      createdAt, updatedAt: Math.max(createdAt, Date.now()),
    }),
    save: async (input) => {
      const result = await saveExpense(db, input, current === null, current?.updatedAt);
      if (result.ok || !result.issues.every((i) => i.code === "possibleDuplicate")) return result;
      // A look-alike is allowed once the user says it really is a second payment.
      const ok = await confirmDialog({ title: t.similarTitle, message: t.similarText, confirmLabel: t.saveAnyway });
      return ok ? saveExpense(db, input, true, undefined, true) : result;
    },
  });
}

function allocationError(r: Extract<AllocationResult, { ok: false }>, members: readonly Member[]): string {
  const name = members.find((m) => m.id === r.memberId)?.name ?? "";
  return fmt(gt().allocation.errors[r.error], { name });
}

/** Derived (never stored) split with a line-by-line calculation that can be checked by hand. */
function breakdown(e: Expense, members: readonly Member[]): HTMLElement {
  const t = gt().allocation;
  const result = allocateExpense(e, members);
  const head = el("h3", { text: t.title });
  if (!result.ok) {
    return el("section", { class: "stack" }, head, el("p", { class: "error-text", text: allocationError(result, members), attrs: { role: "alert" } }));
  }
  const name = (id: string | null) => (id === null ? t.fund : members.find((m) => m.id === id)?.name ?? "");
  const shares = list_(result.rows.map((r) => item({
    id: r.beneficiaryId, leading: avatar(name(r.beneficiaryId)), title: name(r.beneficiaryId),
    lines: [
      r.owedById !== r.beneficiaryId ? fmt(gt().expenses.owedBy, { name: name(r.owedById) }) : null,
      r.bearerId !== r.beneficiaryId ? fmt(gt().expenses.borneBy, { name: name(r.bearerId) }) : null,
    ],
    trailing: [bdi(money(r.amountPaise), "amount")],
  })));
  const table = el("table", { class: "table" },
    el("thead", {}, el("tr", {},
      cell("th", t.beneficiary), cell("th", t.owes), cell("th", t.bears), cell("th", t.amount, "num"), cell("th", t.calculation),
    )),
    el("tbody", {}, ...result.rows.map((r) => el("tr", {},
      cell("td", name(r.beneficiaryId)), cell("td", name(r.owedById)), cell("td", name(r.bearerId)),
      cell("td", money(r.amountPaise), "num"), el("td", { class: "mono", text: r.basis, attrs: { dir: "ltr" } }),
    ))),
    el("tfoot", {}, el("tr", {}, cell("th", t.total), cell("td", ""), cell("td", ""), cell("td", money(result.totalPaise), "num"), cell("td", ""))),
  );
  finishTable(table, t.title);
  return el("section", { class: "stack" },
    head,
    el("p", { class: "muted small", text: joinDot(t.method[result.method], fmt(gt().common.labeled, { label: t.paidBy, value: name(result.payerId) }), fmt(gt().common.labeled, { label: t.total, value: money(result.totalPaise) })) }),
    shares,
    el("details", { class: "card calc" },
      el("summary", { text: gt().expenses.showCalc }),
      el("div", { class: "scroll", attrs: { tabindex: "0" } }, table),
      el("p", { class: "muted small", text: t.rule })),
  );
}

/** Lifecycle progress line for advances (refunds) and reimbursable costs. */
function progress(e: Expense, all: Expense[], members: Member[]): string | null {
  const lg = gt().ledger;
  const label = (done: number, total: number, tpl: string) => {
    const state = done === 0 ? lg.statusOpen : done >= total ? lg.statusClosed : lg.statusPartial;
    return joinDot(fmt(tpl, { done: money(done), total: money(total) }), state);
  };
  if (e.category === "advance") return label(e.amountPaise - advanceRemaining(e, all), e.amountPaise, lg.refunded);
  const cap = reimbursable(e, members);
  if (cap === null || cap === 0) return null;
  return label(cap - (reimbursementRemaining(e, all, members) ?? cap), cap, lg.reimbursed);
}

function actionLabel(a: AuditEntry["action"]): string {
  const lg = gt().ledger;
  return a === "create" ? lg.created : a === "update" ? lg.updated : lg.deleted;
}

function auditList(log: readonly AuditEntry[]): HTMLElement {
  const lg = gt().ledger;
  return el("section", { class: "stack" },
    el("h3", { text: lg.historyTitle }),
    log.length === 0
      ? el("p", { class: "muted", text: lg.noHistory })
      : el("ul", { class: "log" }, ...log.map((a) =>
          el("li", {}, el("span", { text: actionLabel(a.action) }), el("span", { class: "muted small", text: formatDateTime(a.at) })))),
  );
}

function balances(ctx: ViewContext, db: Db, jamaat: Jamaat, members: Member[], expenses: Expense[]): HTMLElement {
  const lg = gt().ledger;
  const bal = computeBalances(expenses, members);
  const problems = findProblems(expenses, members);
  const state = (n: number) => (n > 0 ? lg.owed : n < 0 ? lg.owes : lg.settled);
  const tone = (n: number) => (n > 0 ? "amount pos" : n < 0 ? "amount neg" : "amount");
  const nameOf = (account: string) => (account === FUND ? lg.fund : members.find((m) => m.id === account)?.name ?? "");
  const rows = [...members]
    .sort((a, b) => (bal.get(a.id) ?? 0) - (bal.get(b.id) ?? 0))
    .map((m) => item({
      id: m.id, href: `#/members/statement/${m.id}`, leading: avatar(m.name), title: m.name,
      lines: [state(bal.get(m.id) ?? 0)], trailing: [bdi(money(bal.get(m.id) ?? 0), tone(bal.get(m.id) ?? 0))],
    }));
  const fund = bal.get(FUND) ?? 0;
  rows.push(item({
    id: FUND, leading: tile("wallet", 1), title: lg.fund, lines: [state(fund)], trailing: [bdi(money(fund), tone(fund))],
  }));
  const total = [...bal.values()].reduce((a, b) => a + b, 0);
  const transfers = suggestTransfers(bal);

  /** Turns one piece of advice into a real settlement record, after the user confirms it happened. */
  const record = async (index: number) => {
    const x = transfers[index]!;
    const from = nameOf(x.from);
    const to = nameOf(x.to);
    const ok = await confirmDialog({
      title: lg.settleTitle, message: fmt(lg.settleConfirm, { amount: money(x.paise), from, to }), confirmLabel: lg.settleRecord,
    });
    if (!ok) return;
    const now = Date.now();
    try {
      // Money handed to the pot is a contribution; only member-to-member and pot-to-member are settlements.
      const result = await saveExpense(db, {
        id: newId(), jamaatId: jamaat.id, category: x.to === FUND ? "contribution" : "settlement", date: now,
        description: fmt(lg.settleDescription, { from, to }), amountPaise: x.paise,
        paymentSource: x.from === FUND ? "jamaat" : "member", payerId: x.from === FUND ? null : x.from,
        counterpartyId: x.to === FUND ? null : x.to, linkedExpenseId: null, participantIds: [], foodBasis: null, treatKind: null,
        vehicle: null, transportCost: null, mealTimes: [], periodFrom: null, periodTo: null, createdAt: now, updatedAt: now,
      }, true, undefined, true);
      if (result.ok) notify(gt().common.saved);
      else await alertDialog(lg.settleTitle, result.issues.map((i) => gt().errors.validation[i.code]).join(gt().common.listSep));
    } catch (e) { await alertDialog(lg.settleTitle, errorText(e)); }
    ctx.refresh();
  };

  const advice = onAction(list_(transfers.map((x, i) => item({
    id: String(i), leading: tile("swap", 0), title: fmt(lg.settlePays, { from: nameOf(x.from), to: nameOf(x.to) }),
    lines: [bdi(money(x.paise), "amount")],
    actions: [actionButton("record", { label: lg.settleRecord, iconOnly: false, variant: "secondary" })],
  }))), { record: (i) => void record(Number(i)) });

  return el("div", { class: "stack narrow" },
    pageHead(lg.balances, null, backButton(gt().expenses.back, () => ctx.go(LIST))),
    members.length === 0
      ? emptyState(lg.noMembers, undefined, "members")
      : el("div", { class: "stack" },
          section(lg.settleTitle, transfers.length === 0 ? el("p", { class: "muted", text: lg.settleNone }) : advice),
          section(lg.member, list_(rows))),
    total === 0 ? el("p", { class: "muted small", text: lg.reconciled }) : null,
    problems.length > 0
      ? el("p", { class: "error-text", text: fmt(lg.problems, { n: new Set(problems.map((p) => p.expenseId)).size }), attrs: { role: "status" } })
      : null,
  );
}

async function history(ctx: ViewContext, db: Db, expenses: Expense[]): Promise<HTMLElement> {
  const lg = gt().ledger;
  const log = await loadAudit(db);
  const exists = new Set(expenses.map((e) => e.id));
  const entry = (a: AuditEntry) => {
    const snap = (a.after ?? a.before) as unknown as Expense;
    return item({
      id: a.entityId, href: exists.has(a.entityId) ? `${LIST}/view/${a.entityId}` : undefined,
      leading: categoryTile(snap.category), title: snap.description,
      lines: [joinDot(actionLabel(a.action), formatDateTime(a.at))],
      trailing: [bdi(money(snap.amountPaise), "amount")],
    });
  };
  return el("div", { class: "stack narrow" },
    pageHead(lg.historyTitle, null, backButton(gt().expenses.back, () => ctx.go(LIST))),
    log.items.length === 0 ? emptyState(lg.noHistory, undefined, "info") : list_(log.items.map(entry)),
  );
}
