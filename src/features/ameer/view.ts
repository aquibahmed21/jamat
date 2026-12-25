import type { Db } from "../../db/index.ts";
import { fmt, gt } from "../../guitext.ts";
import { APPOINTMENT_KINDS, type AmeerAppointment, type AppointmentKind, type Jamaat, type Member } from "../../model/types.ts";
import { newId } from "../../model/id.ts";
import { effectiveAmeer, endedNow, isInEffect, sortHistory } from "../../domain/ameer.ts";
import { isPresentAt } from "../../domain/eligibility.ts";
import { formatDateTime, fromInputValue, toInputValue } from "../../ui/datetime.ts";
import { alertDialog, confirmDialog } from "../../ui/dialog.ts";
import { el } from "../../ui/dom.ts";
import { errorText } from "../../ui/errors.ts";
import { field, selectField } from "../../ui/form.ts";
import { emptyState } from "../../ui/states.ts";
import { editor } from "../../ui/editor.ts";
import { actionButton, addButton, avatar, badge, bdi, item, list, onAction } from "../../ui/page.ts";
import type { ViewContext } from "../context.ts";
import { deleteAppointment, endAppointment, saveAppointment } from "./service.ts";
import { notify } from "../../ui/toast.ts";

const BACK = "#/members";

function kindLabel(k: AppointmentKind): string {
  return gt().ameer[k];
}

export function ameerSection(
  ctx: ViewContext, db: Db, members: Member[], appointments: AmeerAppointment[],
): HTMLElement {
  const t = gt().ameer;
  const c = gt().common;
  const now = Date.now();
  const find = (id: string) => members.find((m) => m.id === id);
  const name = (id: string) => find(id)?.name ?? "";
  const eff = effectiveAmeer(appointments, now);
  const current = eff ? find(eff.memberId) : undefined;
  const history = sortHistory(appointments).reverse();
  const byId = (id: string) => appointments.find((a) => a.id === id)!;

  const run = async (work: () => Promise<void>, done: string) => {
    try { await work(); notify(done); } catch (e) { await alertDialog(t.title, errorText(e)); }
    ctx.refresh();
  };
  const remove = async (a: AmeerAppointment) => {
    const ok = await confirmDialog({
      title: t.deleteTitle, message: fmt(t.deleteText, { name: name(a.memberId), kind: kindLabel(a.kind) }),
      confirmLabel: c.delete, destructive: true,
    });
    if (ok) await run(() => deleteAppointment(db, a.id), c.deleted);
  };
  const end = async (a: AmeerAppointment) => {
    const ok = await confirmDialog({
      title: t.endNowTitle, message: fmt(t.endNowText, { name: name(a.memberId) }), confirmLabel: t.endNow,
    });
    if (ok) await run(() => endAppointment(db, a.id), c.saved);
  };

  const entry = (a: AmeerAppointment) => {
    const state = isInEffect(a, now) ? (eff?.appointmentId === a.id ? "inEffect" : "past") : a.startAt > now ? "upcoming" : "past";
    const period = a.endAt === null ? fmt(t.since, { start: formatDateTime(a.startAt) })
      : fmt(c.range, { start: formatDateTime(a.startAt), end: formatDateTime(a.endAt) });
    return item({
      id: a.id, title: name(a.memberId),
      lines: [
        el("span", { class: "badges" },
          badge(kindLabel(a.kind), a.kind === "temporary" ? "warn" : "ok"),
          badge(t[state], state === "inEffect" ? "ok" : "muted")),
        period, a.reason ? bdi(a.reason) : null,
      ],
      actions: [
        actionButton("edit", { label: `${c.edit}: ${name(a.memberId)}`, icon: "edit" }),
        actionButton("delete", { label: `${c.delete}: ${name(a.memberId)}`, icon: "delete" }),
      ],
      below: [endedNow(a, now) ? actionButton("end", { label: t.endNow, iconOnly: false, variant: "secondary" }) : null],
    });
  };

  // "Who is Ameer at a chosen moment?" - the same derivation the app uses everywhere.
  const answer = el("p", { class: "lookup-answer", attrs: { "aria-live": "polite" } });
  const when = field({ label: t.lookupAt, type: "datetime-local", value: toInputValue(now) });
  const look = () => {
    const at = fromInputValue(when.input.value);
    const found = at === null ? null : effectiveAmeer(appointments, at);
    answer.replaceChildren(found ? bdi(`${name(found.memberId)}${c.sep}${kindLabel(found.kind)}`) : t.none);
  };
  when.input.addEventListener("input", look);
  look();

  return el("section", { class: "stack" },
    el("div", { class: "section-head" },
      el("h3", { class: "section-title", text: t.title }),
      addButton(t.add, () => (members.length === 0 ? void alertDialog(t.title, t.needMembers) : ctx.go(`${BACK}/ameer/new`))),
    ),
    el("div", { class: "card ameer-now" },
      eff ? avatar(name(eff.memberId)) : null,
      el("div", {},
        el("div", { class: "muted small", text: t.current }),
        el("div", { class: "big" }, eff ? bdi(`${name(eff.memberId)}${c.sep}${kindLabel(eff.kind)}`) : t.none)),
      current && !isPresentAt(current, now) ? badge(t.absentNow, "warn") : null,
    ),
    history.length === 0
      ? emptyState(t.empty, t.emptyHint, "members")
      : el("div", { class: "stack" },
          onAction(list(history.map(entry)), {
            edit: (id) => ctx.go(`${BACK}/ameer/edit/${id}`),
            delete: (id) => void remove(byId(id)),
            end: (id) => void end(byId(id)),
          }),
          el("details", { class: "card lookup" }, el("summary", { text: t.lookup }), when.root, answer),
        ),
  );
}

export function ameerForm(
  ctx: ViewContext, db: Db, jamaat: Jamaat, members: Member[], current: AmeerAppointment | null,
): HTMLElement {
  const t = gt().ameer;
  const kind = selectField({
    label: t.kind, required: true, value: current?.kind ?? "permanent",
    options: APPOINTMENT_KINDS.map((k) => ({ value: k, label: kindLabel(k) })),
  });
  const fields = {
    memberId: selectField({
      label: t.member, required: true, value: current?.memberId ?? members[0]?.id,
      options: members.map((m) => ({ value: m.id, label: m.name })),
    }),
    kind,
    startAt: field({ label: t.startAt, type: "datetime-local", required: true, value: toInputValue(current?.startAt ?? Date.now()) }),
    endAt: field({
      label: t.endAt, type: "datetime-local",
      value: current?.endAt == null ? "" : toInputValue(current.endAt),
    }),
    reason: field({ label: t.reason, multiline: true, value: current?.reason ?? "" }),
  };
  const hint = el("div", { class: "hint" });
  const syncHint = () => { hint.textContent = kind.input.value === "temporary" ? t.endHintTemporary : t.endHintPermanent; };
  kind.input.addEventListener("change", syncHint);
  syncHint();
  fields.endAt.root.append(hint);

  const id = current?.id ?? newId();
  const createdAt = current?.createdAt ?? Date.now();
  return editor({
    title: current ? t.edit : t.add,
    fields,
    back: BACK,
    go: ctx.go,
    build: () => ({
      id, jamaatId: jamaat.id,
      memberId: fields.memberId.input.value,
      kind: kind.input.value,
      startAt: fromInputValue(fields.startAt.input.value),
      endAt: fromInputValue(fields.endAt.input.value),
      reason: fields.reason.input.value,
      createdAt, updatedAt: Math.max(createdAt, Date.now()),
    }),
    save: (input) => saveAppointment(db, input, current === null, current?.updatedAt),
  });
}
