import { getDb, type Db } from "../../db/index.ts";
import { DbError } from "../../db/errors.ts";
import { fmt, gt } from "../../guitext.ts";
import type { AmeerAppointment, Jamaat, Member } from "../../model/types.ts";
import { attendanceStatus, isAwayAt, isPresentAt } from "../../domain/eligibility.ts";
import { button } from "../../ui/button.ts";
import { formatDateTime, fromInputValue, toInputValue } from "../../ui/datetime.ts";
import { alertDialog, confirmDialog } from "../../ui/dialog.ts";
import { el } from "../../ui/dom.ts";
import { errorText } from "../../ui/errors.ts";
import { field } from "../../ui/form.ts";
import { editor } from "../../ui/editor.ts";
import { listEditor } from "../../ui/listeditor.ts";
import { actionButton, addButton, badge, bdi, list, meta, notFound, onAction, pageHead, row, rowActions } from "../../ui/page.ts";
import { ameerForm, ameerSection } from "../ameer/view.ts";
import { emptyState } from "../../ui/states.ts";
import { newId } from "../../model/id.ts";
import { deleteJamaat, deleteMember, listMembers, loadJamaat, saveJamaat, saveMember } from "./service.ts";
import { notify } from "../../ui/toast.ts";
import type { ViewContext } from "../context.ts";
import { statementView } from "./statement.ts";

const LIST = "#/members";

export async function renderMembers(ctx: ViewContext): Promise<HTMLElement> {
  const db = await getDb();
  const [section, id] = ctx.rest;
  const { jamaat, malformed } = await loadJamaat(db);
  if (section === "jamaat") return jamaatForm(ctx, db, jamaat);
  if (!jamaat) return noJamaat(ctx);
  const members = await listMembers(db, jamaat.id);
  const appointments = await db.appointments.listBy("jamaatId", jamaat.id);
  const damaged = malformed + members.malformed.length + appointments.malformed.length;
  if (section === "ameer") {
    const [action, apptId] = ctx.rest.slice(1);
    const current = action === "edit" ? appointments.items.find((a) => a.id === apptId) ?? null : null;
    if (action === "edit" && !current) return notFound();
    return ameerForm(ctx, db, jamaat, members.items, current);
  }
  if (section === "new") return memberForm(ctx, db, jamaat, null);
  if (section === "edit" || section === "statement") {
    const m = members.items.find((x) => x.id === id);
    if (!m) return notFound();
    if (section === "edit") return memberForm(ctx, db, jamaat, m);
    return statementView(ctx, m, members.items, (await db.expenses.listBy("jamaatId", jamaat.id)).items);
  }
  return overview(ctx, db, jamaat, members.items, appointments.items, damaged);
}

function noJamaat(ctx: ViewContext): HTMLElement {
  const t = gt().members;
  const box = emptyState(t.noJamaatTitle, t.noJamaatHint, "members");
  box.append(addButton(t.createJamaat, () => ctx.go(`${LIST}/jamaat`)));
  return box;
}

export function periodText(j: Jamaat): string {
  const t = gt().members;
  return fmt(t.period, { start: formatDateTime(j.startAt), end: j.endAt === null ? t.openEnded : formatDateTime(j.endAt) });
}

function overview(ctx: ViewContext, db: Db, jamaat: Jamaat, members: Member[], appointments: AmeerAppointment[], damaged: number): HTMLElement {
  const t = gt().members;
  const c = gt().common;
  const now = Date.now();
  const sorted = [...members].sort((a, b) => a.joinAt - b.joinAt);
  const byId = (id: string) => members.find((m) => m.id === id)!;

  const removeJamaat = async () => {
    const ok = await confirmDialog({
      title: t.deleteJamaatTitle, message: fmt(t.deleteJamaatText, { name: jamaat.name, n: members.length }),
      confirmLabel: c.delete, destructive: true,
    });
    if (!ok) return;
    try { await deleteJamaat(db, jamaat.id); notify(c.deleted); } catch (e) { await alertDialog(t.cannotDelete, errorText(e)); }
    ctx.refresh();
  };
  const removeMember = async (m: Member) => {
    const ok = await confirmDialog({
      title: t.deleteMemberTitle, message: fmt(t.deleteMemberText, { name: m.name }), confirmLabel: c.delete, destructive: true,
    });
    if (!ok) return;
    try {
      await deleteMember(db, m.id);
      notify(c.deleted);
    } catch (e) {
      const inUse = e instanceof DbError && e.code === "inUse";
      await alertDialog(t.cannotDelete, inUse ? `${errorText(e)}. ${t.leaveInstead}` : errorText(e));
    }
    ctx.refresh();
  };

  const present = members.filter((m) => isPresentAt(m, now)).length;
  const items = sorted.length === 0
    ? emptyState(t.noMembersTitle, t.noMembersHint, "members")
    : onAction(list(sorted.map((m) => memberRow(jamaat, m, now)), "cards"), {
        statement: (id) => ctx.go(`${LIST}/statement/${id}`),
        edit: (id) => ctx.go(`${LIST}/edit/${id}`),
        delete: (id) => void removeMember(byId(id)),
      });

  return el("div", { class: "stack" },
    pageHead(jamaat.name, periodText(jamaat),
      button({ label: c.edit, icon: "edit", onClick: () => ctx.go(`${LIST}/jamaat`) }),
      button({ label: c.delete, icon: "delete", variant: "danger", onClick: () => void removeJamaat() }),
    ),
    jamaat.notes ? el("p", { class: "muted" }, bdi(jamaat.notes)) : null,
    el("div", { class: "split" },
      el("section", { class: "stack split-main" },
        el("div", { class: "section-head" },
          el("div", {},
            el("h3", { class: "section-title", text: gt().nav.members }),
            el("p", { class: "muted small", text: fmt(t.presentNow, { n: present, total: members.length }) })),
          addButton(t.addMember, () => ctx.go(`${LIST}/new`)),
        ),
        items,
        damaged > 0 ? el("p", { class: "error-text", text: fmt(t.damaged, { n: damaged }), attrs: { role: "status" } }) : null,
      ),
      el("aside", { class: "split-side" }, ameerSection(ctx, db, members, appointments)),
    ),
  );
}

function memberRow(jamaat: Jamaat, m: Member, now: number): HTMLElement {
  const t = gt().members;
  const c = gt().common;
  const st = attendanceStatus(m, jamaat);
  const state = isPresentAt(m, now) ? badge(t.present, "ok")
    : isAwayAt(m, now) ? badge(t.away, "warn")
    : badge(m.joinAt > now ? t.notYet : t.left, "muted");
  const stamp = (label: string, ms: number) => meta(fmt(c.labeled, { label, value: formatDateTime(ms) }));

  return row(m.id, [
    el("strong", {}, bdi(m.name)),
    el("div", { class: "badges" }, state, st.late ? badge(t.late, "warn") : null, st.early ? badge(t.early, "warn") : null),
    stamp(t.joinAt, m.joinAt),
    m.leaveAt === null ? null : stamp(t.leaveAt, m.leaveAt),
    ...m.absences.map((a) => meta(fmt(t.absence, { range: fmt(c.range, { start: formatDateTime(a.from), end: formatDateTime(a.to) }) }))),
    m.phone ? meta(el("span", { text: m.phone, attrs: { dir: "ltr" } })) : null,
  ], rowActions(
    actionButton("statement", { label: `${t.statement}: ${m.name}`, icon: "statement" }),
    actionButton("edit", { label: `${c.edit}: ${m.name}`, icon: "edit" }),
    actionButton("delete", { label: `${c.delete}: ${m.name}`, icon: "delete" }),
  ));
}

function jamaatForm(ctx: ViewContext, db: Db, current: Jamaat | null): HTMLElement {
  const t = gt().members;
  const fields = {
    name: field({ label: t.name, required: true, value: current?.name ?? "" }),
    startAt: field({ label: t.startAt, type: "datetime-local", required: true, value: toInputValue(current?.startAt ?? Date.now()) }),
    endAt: field({ label: t.endAt, type: "datetime-local", hint: t.endHint, value: current?.endAt == null ? "" : toInputValue(current.endAt) }),
    notes: field({ label: t.notes, multiline: true, value: current?.notes ?? "" }),
  };
  const id = current?.id ?? newId();
  const createdAt = current?.createdAt ?? Date.now();
  return editor({
    title: current ? t.editJamaat : t.createJamaat,
    fields, back: LIST, go: ctx.go,
    build: () => ({
      id,
      name: fields.name.input.value,
      startAt: fromInputValue(fields.startAt.input.value),
      endAt: fromInputValue(fields.endAt.input.value),
      notes: fields.notes.input.value,
      createdAt,
      updatedAt: Math.max(createdAt, Date.now()),
    }),
    save: (input) => saveJamaat(db, input, current === null, current?.updatedAt),
  });
}

interface AbsenceDraft { from: string; to: string }

function absenceInput(label: string, index: number, value: string, set: (v: string) => void): HTMLElement {
  const input = el("input", { class: "input", attrs: { type: "datetime-local", "aria-label": `${label} ${index + 1}` } });
  input.value = value;
  input.addEventListener("input", () => set(input.value));
  return el("label", { class: "field" }, el("span", { class: "small", text: label }), input);
}

function memberForm(ctx: ViewContext, db: Db, jamaat: Jamaat, current: Member | null): HTMLElement {
  const t = gt().members;
  const fields = {
    name: field({ label: t.name, required: true, value: current?.name ?? "" }),
    phone: field({ label: t.phone, type: "tel", value: current?.phone ?? "" }),
    joinAt: field({ label: t.joinAt, type: "datetime-local", required: true, value: toInputValue(current?.joinAt ?? Date.now()) }),
    leaveAt: field({ label: t.leaveAt, type: "datetime-local", hint: t.leaveHint, value: current?.leaveAt == null ? "" : toInputValue(current.leaveAt) }),
    absences: listEditor<AbsenceDraft>({
      label: t.absences, hint: t.absencesHint, addLabel: t.addAbsence,
      initial: (current?.absences ?? []).map((a) => ({ from: toInputValue(a.from), to: toInputValue(a.to) })),
      blank: () => ({ from: toInputValue(Date.now()), to: "" }),
      fields: (a, i) => [
        absenceInput(t.absenceFrom, i, a.from, (v) => { a.from = v; }),
        absenceInput(t.absenceTo, i, a.to, (v) => { a.to = v; }),
      ],
    }),
    notes: field({ label: t.notes, multiline: true, value: current?.notes ?? "" }),
  };
  const id = current?.id ?? newId();
  const createdAt = current?.createdAt ?? Date.now();
  return editor({
    title: current ? t.editMember : t.addMember,
    fields, back: LIST, go: ctx.go,
    build: () => ({
      id,
      jamaatId: jamaat.id,
      name: fields.name.input.value,
      phone: fields.phone.input.value,
      joinAt: fromInputValue(fields.joinAt.input.value),
      leaveAt: fromInputValue(fields.leaveAt.input.value),
      absences: fields.absences.values().map((a) => ({ from: fromInputValue(a.from), to: fromInputValue(a.to) })),
      notes: fields.notes.input.value,
      createdAt,
      updatedAt: Math.max(createdAt, Date.now()),
    }),
    save: (input) => saveMember(db, input, current === null, current?.updatedAt),
  });
}
