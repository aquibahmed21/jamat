import type { Db } from "../../db/index.ts";
import { fmt, gt } from "../../guitext.ts";
import type { AmeerAppointment, Expense, Jamaat, Member } from "../../model/types.ts";
import { fundHolderId, fundStatus } from "../../domain/fund.ts";
import { effectiveAmeer } from "../../domain/ameer.ts";
import { parseRupees } from "../../domain/money.ts";
import { money } from "../../utils/format.ts";
import { button } from "../../ui/button.ts";
import { confirmDialog } from "../../ui/dialog.ts";
import { setDirty } from "../../ui/dirty.ts";
import { el } from "../../ui/dom.ts";
import { errorText } from "../../ui/errors.ts";
import { field, form, formMessage, selectField } from "../../ui/form.ts";
import { avatar, backButton, bdi, pageHead, stat } from "../../ui/page.ts";
import { emptyState } from "../../ui/states.ts";
import { notify } from "../../ui/toast.ts";
import { saveJamaat } from "../members/service.ts";
import type { ViewContext } from "../context.ts";
import { saveContribution } from "./contribution.ts";

/** The pot at a glance: what the holder should have, and where it came from. */
export function fundCard(expenses: readonly Expense[], holderName: string | null, extra: Node | null, ...actions: Node[]): HTMLElement {
  const t = gt().collect;
  const fund = fundStatus(expenses);
  return el("section", { class: "card fund" },
    el("div", {},
      el("p", { class: "muted small", text: fund.cashPaise < 0 ? t.over : t.inHand }),
      el("p", { class: fund.cashPaise < 0 ? "money-big amount neg" : "money-big" }, bdi(money(Math.abs(fund.cashPaise)))),
      holderName ? el("p", { class: "muted small" }, bdi(holderName)) : null),
    el("dl", { class: "stats" }, stat(t.collected, money(fund.collectedPaise)), stat(t.spent, money(fund.spentPaise)), extra),
    actions.length ? el("div", { class: "actions" }, ...actions) : null,
  );
}

/** One screen to record what every member handed over, with different amounts allowed. */
export function collectView(
  ctx: ViewContext, db: Db, jamaat: Jamaat, members: Member[], appointments: AmeerAppointment[], expenses: Expense[],
  back: string,
): HTMLElement {
  const t = gt().collect;
  const head = pageHead(t.title, null, backButton(gt().expenses.back, () => ctx.go(back)));
  if (members.length === 0) return el("div", { class: "stack narrow" }, head, emptyState(t.noMembers, undefined, "members"));

  const now = Date.now();
  const nameOf = (id: string | null) => members.find((m) => m.id === id)?.name ?? null;
  const ameer = nameOf(effectiveAmeer(appointments, now)?.memberId ?? null);
  const holder = selectField({
    label: t.holder, value: jamaat.treasurerId ?? "",
    options: [
      { value: "", label: ameer ? fmt(t.holderAmeer, { name: ameer }) : t.holderNoAmeer },
      ...members.map((m) => ({ value: m.id, label: m.name })),
    ],
  });
  const summary = () => fundCard(expenses, nameOf(fundHolderId(jamaat, appointments, now)), null);
  let card = summary();
  // Saved in place, without rebuilding the screen: amounts already typed below must survive.
  holder.input.addEventListener("change", async () => {
    try {
      const result = await saveJamaat(db, { ...jamaat, treasurerId: holder.input.value || null, updatedAt: Math.max(jamaat.createdAt, Date.now()) }, false, jamaat.updatedAt);
      if (!result.ok) return;
      jamaat = result.value;
      const next = summary();
      card.replaceWith(next);
      card = next;
      notify(gt().common.saved);
    } catch (e) { message.set(errorText(e)); }
  });

  const given = fundStatus(expenses).givenBy;
  const inputs = members.map((m) => {
    const f = field({ label: m.name, inputMode: "decimal", hint: fmt(t.given, { amount: money(given.get(m.id) ?? 0) }) });
    f.root.classList.add("collect-row");
    f.root.prepend(avatar(m.name));
    f.input.addEventListener("input", () => setDirty(true));
    return { member: m, field: f };
  });

  const same = field({ label: t.same, inputMode: "decimal" });
  const fill = button({
    label: t.fill,
    onClick: () => {
      for (const i of inputs) i.field.input.value = same.input.value;
      if (same.input.value.trim() !== "") setDirty(true);
    },
  });

  const message = formMessage();
  const submit = button({ label: t.record, icon: "check", variant: "primary", type: "submit" });

  const record = async () => {
    message.set(null);
    const rows: { member: Member; paise: number }[] = [];
    let invalid: (typeof inputs)[number]["field"] | null = null;
    for (const { member, field: f } of inputs) {
      const text = f.input.value.trim();
      const paise = text === "" ? null : parseRupees(text);
      f.setError(text !== "" && paise === null ? gt().errors.validation.outOfRange : null);
      if (text !== "" && paise === null) invalid ??= f;
      if (paise !== null) rows.push({ member, paise });
    }
    if (invalid) { invalid.focus(); return; }
    if (rows.length === 0) { message.set(t.none); return; }
    submit.disabled = true;
    let saved = 0;
    try {
      const similar: typeof rows = [];
      for (const r of rows) {
        const result = await saveContribution(db, jamaat.id, r.member, r.paise, now);
        if (result.ok) saved++;
        else if (result.issues.every((i) => i.code === "possibleDuplicate")) similar.push(r);
      }
      if (similar.length > 0 && await confirmDialog({ title: t.title, message: t.again, confirmLabel: gt().expenses.saveAnyway })) {
        for (const r of similar) if ((await saveContribution(db, jamaat.id, r.member, r.paise, now, true)).ok) saved++;
      }
      notify(fmt(saved === rows.length ? t.saved : t.partial, { n: saved }));
    } catch (e) {
      notify(fmt(t.partial, { n: saved }));
      message.set(errorText(e));
      submit.disabled = false;
      if (saved === 0) return;
    }
    setDirty(false);
    ctx.refresh();
  };

  return el("div", { class: "stack narrow" },
    head,
    card,
    el("div", { class: "card" }, holder.root),
    el("div", { class: "card" }, form(record,
      el("div", { class: "fill-row wide" }, same.root, fill),
      ...inputs.map((i) => i.field.root),
      message.root,
      el("p", { class: "muted small wide", text: t.note }),
      el("div", { class: "actions wide" }, submit),
    )),
  );
}
