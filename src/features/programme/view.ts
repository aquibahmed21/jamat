import { getDb, type Db } from "../../db/index.ts";
import { fmt, gt } from "../../guitext.ts";
import type { Jamaat, Member, ProgrammeActivity, ProgrammeTemplate, TemplateItem } from "../../model/types.ts";
import { newId } from "../../model/id.ts";
import { addDays, dayKey, defaultDay } from "../../domain/day.ts";
import { findOverlaps, formatTime, memberClashes, moveBy, moveTo, nextOrder, parseTime, STANDARD_PROGRAMME, type PresetKey } from "../../domain/timetable.ts";
import { button } from "../../ui/button.ts";
import { alertDialog, choiceDialog, confirmDialog } from "../../ui/dialog.ts";
import { el } from "../../ui/dom.ts";
import { editor } from "../../ui/editor.ts";
import { errorText } from "../../ui/errors.ts";
import { checkGroup, field } from "../../ui/form.ts";
import { listEditor } from "../../ui/listeditor.ts";
import { emptyState } from "../../ui/states.ts";
import { actionButton, addButton, backButton, badge, bdi, item, list, notFound, onAction, pageHead, tile } from "../../ui/page.ts";
import { setDirty } from "../../ui/dirty.ts";
import { formatDay, formatWeekday, joinList } from "../../utils/format.ts";
import { listMembers, loadJamaat } from "../members/service.ts";
import type { ViewContext } from "../context.ts";
import {
  addStandardProgramme, applyOrder, applyTemplate, deleteActivity, deleteTemplate, loadProgramme, loadTemplates, saveActivity,
  saveTemplate, templateFromDay, type ApplyMode,
} from "./service.ts";
import { byLabel, focusAfterRender } from "../../ui/focus.ts";
import { notify } from "../../ui/toast.ts";

const LIST = "#/programme";
const dayHash = (date: string) => `${LIST}/day/${date}`;
const isDay = (v: string | undefined): v is string => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "");
/** Set just before a move re-renders the day, so reorder mode stays on. */
let reorderingOn = false;

export async function renderProgramme(ctx: ViewContext): Promise<HTMLElement> {
  const t = gt().programme;
  const db = await getDb();
  const { jamaat } = await loadJamaat(db);
  if (!jamaat) {
    const box = emptyState(t.noJamaatTitle, t.noJamaatHint, "programme");
    box.append(button({ label: t.goMembers, onClick: () => ctx.go("#/members") }));
    return box;
  }
  const members = (await listMembers(db, jamaat.id)).items;
  const [part, a, b] = ctx.rest;
  const fallback = defaultDay(jamaat, Date.now());

  if (part === "templates") {
    if (a === "new") return saveDayForm(ctx, db, jamaat, isDay(b) ? b : fallback);
    const templates = (await loadTemplates(db, jamaat.id)).items;
    if (a === "edit") {
      const current = templates.find((x) => x.id === b);
      return current ? templateForm(ctx, db, current) : notFound();
    }
    return templateList(ctx, db, templates);
  }
  if (part === "edit") {
    const current = a ? await db.activities.get(a) : null;
    if (!current) return notFound();
    return activityForm(ctx, db, jamaat, members, (await loadProgramme(db, jamaat.id, current.date)).items, current, current.date);
  }
  const date = isDay(a) ? a : fallback;
  const items = (await loadProgramme(db, jamaat.id, date)).items;
  if (part === "new") return activityForm(ctx, db, jamaat, members, items, null, date);
  return timetable(ctx, db, jamaat, members, items, date, (await loadTemplates(db, jamaat.id)).items);
}

const MAX_STRIP_DAYS = 31;

/** The Jamaat's days as chips, with previous / next / any date for the rest. */
function dayPicker(ctx: ViewContext, jamaat: Jamaat, date: string): HTMLElement {
  const t = gt().programme;
  const input = el("input", { class: "input", attrs: { type: "date", "aria-label": t.day } });
  input.value = date;
  input.addEventListener("change", () => { if (isDay(input.value)) ctx.go(dayHash(input.value)); });
  const step = (label: string, icon: "prev" | "next", by: number) =>
    button({ label, icon, iconOnly: true, onClick: () => ctx.go(dayHash(addDays(date, by))) });
  const today = dayKey(Date.now());

  const days: string[] = [];
  const last = jamaat.endAt === null ? addDays(today, 3) : dayKey(jamaat.endAt - 1);
  for (let d = dayKey(jamaat.startAt); d <= last && days.length < MAX_STRIP_DAYS; d = addDays(d, 1)) days.push(d);
  const strip = el("div", { class: "day-strip", attrs: { role: "group", "aria-label": t.days } },
    ...days.map((d) => {
      const b = el("button", { class: d === today ? "day-chip today" : "day-chip", attrs: { type: "button", "aria-pressed": String(d === date) } },
        el("span", { text: formatWeekday(d) }), el("strong", { text: String(Number(d.slice(8))) }));
      b.setAttribute("aria-label", formatDay(d));
      b.addEventListener("click", () => ctx.go(dayHash(d)));
      return b;
    }));
  queueMicrotask(() => strip.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" }));

  return el("div", { class: "stack day-picker" },
    strip,
    el("div", { class: "daybar" },
      step(t.prevDay, "prev", -1), input, step(t.nextDay, "next", 1),
      date === today ? null : button({ label: t.today, onClick: () => ctx.go(dayHash(today)) })),
  );
}

/** Copies a template onto the shown day. A day that already has activities asks first: replace, append or cancel. */
async function apply(db: Db, template: ProgrammeTemplate, date: string, existing: number): Promise<boolean> {
  const t = gt().programme;
  let mode: ApplyMode = "append";
  if (existing > 0) {
    const picked = await choiceDialog<ApplyMode>(t.applyTitle, fmt(t.applyText, { day: formatDay(date), n: existing }), [
      { value: "append", label: t.append, variant: "primary" },
      { value: "replace", label: t.replace, variant: "danger" },
    ]);
    if (!picked) return false;
    mode = picked;
  }
  try { await applyTemplate(db, template, date, mode); notify(gt().common.saved); }
  catch (e) { await alertDialog(t.title, errorText(e)); }
  return true;
}

function timetable(
  ctx: ViewContext, db: Db, jamaat: Jamaat, members: Member[], items: ProgrammeActivity[], date: string,
  templates: ProgrammeTemplate[],
): HTMLElement {
  const t = gt().programme;
  const c = gt().common;
  const title = (id: string) => items.find((a) => a.id === id)?.title ?? "";
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "";
  const overlaps = findOverlaps(items);
  const clashes = memberClashes(items);
  const overlapping = (id: string) => overlaps.flatMap((o) => (o.a === id ? [o.b] : o.b === id ? [o.a] : []));

  /** Saves a new order; focus returns to the same control afterwards and the move is announced. */
  const persist = async (ordered: ProgrammeActivity[], moved?: ProgrammeActivity, control?: "moveUp" | "moveDown") => {
    try {
      await applyOrder(db, items, ordered);
      if (moved) {
        notify(fmt(t.moved, { title: moved.title, n: ordered.findIndex((x) => x.id === moved.id) + 1 }));
        if (control) {
          // The other arrow is the fallback when this one is disabled at the end of the list.
          const other = control === "moveUp" ? "moveDown" : "moveUp";
          focusAfterRender(byLabel(`${c[control]}: ${moved.title}`), byLabel(`${c[other]}: ${moved.title}`));
        }
      }
    } catch (e) { await alertDialog(t.title, errorText(e)); }
    reorderingOn = control !== undefined;
    ctx.refresh();
  };

  const now = new Date();
  const nowMin = date === dayKey(now.getTime()) ? now.getHours() * 60 + now.getMinutes() : -1;
  const entry = (a: ProgrammeActivity, index: number): HTMLElement => {
    const other = overlapping(a.id);
    const live = a.endMin !== null && a.startMin <= nowMin && nowMin < a.endMin;
    const move = (control: "moveUp" | "moveDown", icon: "up" | "down", off: boolean) => {
      const b = actionButton(control, { label: `${c[control]}: ${a.title}`, icon });
      b.disabled = off;
      return b;
    };
    const lines = [a.location, ...a.responsibleIds.map(name)].filter(Boolean);
    const li = el("li", { class: live ? "item slot live" : "item slot", attrs: { "data-id": a.id } },
      el("a", { class: "item-main", attrs: { href: `${LIST}/edit/${a.id}` } },
        el("span", { class: "time", attrs: { dir: "ltr" } },
          el("strong", { text: formatTime(a.startMin) }),
          a.endMin === null ? null : el("span", { text: formatTime(a.endMin) })),
        el("span", { class: "item-body" },
          el("span", { class: "item-title" }, bdi(a.title), live ? badge(t.nowBadge, "ok") : null),
          lines.length > 0 ? el("span", { class: "item-line", text: joinList(lines) }) : null,
          other.length > 0
            ? el("span", { class: "item-line" }, badge(fmt(t.overlapsWith, { names: joinList(other.map(title)) }), "warn"))
            : null)),
      el("div", { class: "item-actions reorder" },
        move("moveUp", "up", index === 0),
        move("moveDown", "down", index === items.length - 1)),
    );
    li.draggable = true;
    return li;
  };

  const byId = (id: string) => items.find((a) => a.id === id)!;
  const timeline = () => {
    const ul = list(items.map(entry));
    ul.classList.add("timetable");
    ul.setAttribute("data-timetable", "");
    onAction(ul, {
      moveUp: (id) => void persist(moveBy(items, id, -1), byId(id), "moveUp"),
      moveDown: (id) => void persist(moveBy(items, id, 1), byId(id), "moveDown"),
    });
    dragToReorder(ul, items, (ordered, moved) => void persist(ordered, moved));
    return ul;
  };

  const addStandard = async () => {
    const ok = await confirmDialog({
      title: t.standardTitle, message: fmt(t.standardText, { n: STANDARD_PROGRAMME.length }), confirmLabel: t.addStandard,
    });
    if (!ok) return;
    try { await addStandardProgramme(db, jamaat.id, t.presets as Record<PresetKey, string>, items, date); notify(c.saved); }
    catch (e) { await alertDialog(t.title, errorText(e)); }
    ctx.refresh();
  };

  /** Templates and the standard list, in one sheet instead of a row of controls above the day. */
  const tools = async () => {
    const picked = await choiceDialog<string>(t.tools, undefined, [
      ...templates.map((x) => ({ value: `apply:${x.id}`, label: fmt(t.useTemplate, { name: x.name }), variant: "secondary" as const })),
      ...(items.length > 0 ? [{ value: "save", label: t.saveAsTemplate, variant: "secondary" as const }] : []),
      ...(templates.length > 0 ? [{ value: "manage", label: t.templates, variant: "secondary" as const }] : []),
      { value: "standard", label: t.addStandard, variant: "secondary" },
    ]);
    if (picked === "save") ctx.go(`${LIST}/templates/new/${date}`);
    else if (picked === "manage") ctx.go(`${LIST}/templates`);
    else if (picked === "standard") await addStandard();
    else if (picked) {
      const chosen = templates.find((x) => `apply:${x.id}` === picked);
      if (chosen && await apply(db, chosen, date, items.length)) ctx.refresh();
    }
  };

  const warnings = [
    ...(overlaps.length > 0 ? [fmt(t.overlapSummary, { n: overlaps.length })] : []),
    ...clashes.map((x) => fmt(t.memberClash, { name: name(x.memberId), a: title(x.a), b: title(x.b) })),
  ];

  let body: HTMLElement;
  if (items.length === 0) {
    body = emptyState(t.emptyTitle, t.emptyHint, "programme");
    body.append(button({ label: t.addStandard, icon: "plus", onClick: () => void addStandard() }));
  } else {
    body = timeline();
  }

  // Move Up / Move Down appear only while reordering, so the day reads as a timetable the rest of the time.
  const page = el("div", { class: "stack narrow programme" });
  const reorder = button({ label: t.reorder, icon: "sort", onClick: () => {
    const on = page.classList.toggle("reordering");
    reorder.setAttribute("aria-pressed", String(on));
    reorder.querySelector("span")!.textContent = on ? t.reorderDone : t.reorder;
    hint.hidden = !on;
  } });
  reorder.setAttribute("aria-pressed", "false");
  const hint = el("p", { class: "muted small", text: t.dragHint });
  hint.hidden = true;
  if (reorderingOn) { reorderingOn = false; queueMicrotask(() => reorder.click()); }

  page.append(...[
    pageHead(t.title, formatDay(date), addButton(t.add, () => ctx.go(`${LIST}/new/${date}`))),
    dayPicker(ctx, jamaat, date),
    el("div", { class: "toolbar" },
      items.length > 1 ? reorder : el("span"),
      button({ label: t.tools, icon: "copy", variant: "ghost", onClick: () => void tools() })),
    hint,
    warnings.length === 0 ? null
      : el("ul", { class: "notice", attrs: { role: "status" } }, ...warnings.map((w) => el("li", { text: w }))),
    body,
  ].filter((n): n is HTMLElement => n !== null));
  return page;
}

/** Pointer drag-and-drop, delegated to the list. Move Up / Move Down are the keyboard and touch alternative. */
function dragToReorder(
  ul: HTMLElement, items: ProgrammeActivity[], done: (ordered: ProgrammeActivity[], moved: ProgrammeActivity) => void,
): void {
  let dragId: string | null = null;
  const rowOf = (ev: Event) => (ev.target as Element).closest<HTMLElement>("li[data-id]");
  const after = (ev: DragEvent, li: HTMLElement) => {
    const r = li.getBoundingClientRect();
    return ev.clientY > r.top + r.height / 2;
  };
  const clear = () => ul.querySelectorAll(".drop-before,.drop-after").forEach((n) => n.classList.remove("drop-before", "drop-after"));
  ul.addEventListener("dragstart", (ev) => {
    const li = rowOf(ev);
    if (!li) return;
    dragId = li.dataset.id!;
    ev.dataTransfer?.setData("text/plain", dragId);
    if (ev.dataTransfer) ev.dataTransfer.effectAllowed = "move";
    li.classList.add("dragging");
  });
  ul.addEventListener("dragend", (ev) => { dragId = null; clear(); rowOf(ev)?.classList.remove("dragging"); });
  ul.addEventListener("dragover", (ev) => {
    const li = rowOf(ev);
    if (dragId === null || !li) return;
    ev.preventDefault();
    clear();
    li.classList.add(after(ev, li) ? "drop-after" : "drop-before");
  });
  ul.addEventListener("drop", (ev) => {
    const li = rowOf(ev);
    const moved = items.find((x) => x.id === dragId);
    if (!li || !moved) return;
    ev.preventDefault();
    const index = items.findIndex((x) => x.id === li.dataset.id);
    const from = items.indexOf(moved);
    let to = index + (after(ev, li) ? 1 : 0);
    if (from < to) to -= 1; // the dragged item leaves its old slot first
    dragId = null;
    done(moveTo(items, moved.id, to), moved);
  });
}

function activityForm(
  ctx: ViewContext, db: Db, jamaat: Jamaat, members: Member[], items: ProgrammeActivity[],
  current: ProgrammeActivity | null, date: string,
): HTMLElement {
  const t = gt().programme;
  const fields = {
    title: field({ label: t.activityTitle, required: true, value: current?.title ?? "" }),
    date: field({ label: t.day, type: "date", required: true, value: date }),
    startMin: field({ label: t.startTime, type: "time", required: true, value: current ? formatTime(current.startMin) : "" }),
    endMin: field({ label: t.endTime, type: "time", hint: t.endHint, value: current?.endMin == null ? "" : formatTime(current.endMin) }),
    location: field({ label: t.location, value: current?.location ?? "" }),
    responsibleIds: checkGroup({
      label: t.responsible, options: members.map((m) => ({ value: m.id, label: m.name })), selected: current?.responsibleIds,
    }),
    notes: field({ label: t.notes, multiline: true, value: current?.notes ?? "" }),
  };
  const id = current?.id ?? newId();
  const createdAt = current?.createdAt ?? Date.now();
  const remove = async () => {
    const c = gt().common;
    const ok = await confirmDialog({
      title: t.deleteTitle, message: fmt(t.deleteText, { title: current!.title }), confirmLabel: c.delete, destructive: true,
    });
    if (!ok) return;
    try { await deleteActivity(db, current!.id); setDirty(false); notify(c.deleted); ctx.go(dayHash(date)); }
    catch (e) { await alertDialog(t.title, errorText(e)); }
  };
  return editor({
    title: current ? t.edit : t.add,
    fields, back: dayHash(date), go: ctx.go,
    extra: [current
      ? el("div", { class: "wide danger-zone" }, button({ label: `${gt().common.delete}: ${current.title}`, icon: "delete", variant: "ghost", onClick: () => void remove() }))
      : null],
    build: () => ({
      id, jamaatId: jamaat.id,
      date: fields.date.input.value,
      title: fields.title.input.value,
      startMin: parseTime(fields.startMin.input.value),
      endMin: parseTime(fields.endMin.input.value),
      location: fields.location.input.value,
      responsibleIds: fields.responsibleIds.values(),
      order: current?.order ?? nextOrder(items), // time edits never move an activity in the manual order
      notes: fields.notes.input.value,
      createdAt, updatedAt: Math.max(createdAt, Date.now()),
    }),
    save: (input) => saveActivity(db, input, current === null, current?.updatedAt),
  });
}

function saveDayForm(ctx: ViewContext, db: Db, jamaat: Jamaat, date: string): HTMLElement {
  const t = gt().programme;
  const fields = { name: field({ label: t.templateName, required: true }) };
  return editor({
    title: t.saveAsTemplate, fields, back: dayHash(date), go: ctx.go,
    build: () => fields.name.input.value,
    save: async (name) => templateFromDay(db, jamaat.id, name as string, (await loadProgramme(db, jamaat.id, date)).items),
  });
}

function templateList(ctx: ViewContext, db: Db, templates: ProgrammeTemplate[]): HTMLElement {
  const t = gt().programme;
  const c = gt().common;
  const remove = async (id: string) => {
    const x = templates.find((y) => y.id === id)!;
    const ok = await confirmDialog({
      title: t.deleteTemplateTitle, message: fmt(t.deleteTemplateText, { name: x.name }), confirmLabel: c.delete, destructive: true,
    });
    if (!ok) return;
    try { await deleteTemplate(db, id); notify(c.deleted); } catch (e) { await alertDialog(t.title, errorText(e)); }
    ctx.refresh();
  };
  return el("div", { class: "stack narrow" },
    pageHead(t.templates, null, backButton(t.backToDay, () => ctx.go(LIST))),
    templates.length === 0
      ? emptyState(t.noTemplatesTitle, t.noTemplatesHint, "programme")
      : onAction(list(templates.map((x) => item({
          id: x.id, href: `${LIST}/templates/edit/${x.id}`, leading: tile("programme", 0), title: x.name,
          lines: [fmt(t.itemCount, { n: x.items.length })],
          actions: [actionButton("delete", { label: `${c.delete}: ${x.name}`, icon: "delete" })],
        }))), { delete: (id) => void remove(id) }),
  );
}

interface ItemDraft extends Omit<TemplateItem, "startMin" | "endMin"> { start: string; end: string }

function templateForm(ctx: ViewContext, db: Db, current: ProgrammeTemplate): HTMLElement {
  const t = gt().programme;
  const input = (label: string, index: number, type: string, value: string, set: (v: string) => void) => {
    const node = el("input", { class: "input", attrs: { type, "aria-label": `${label} ${index + 1}`, autocomplete: "off" } });
    node.value = value;
    node.addEventListener("input", () => set(node.value));
    return node;
  };
  const fields = {
    name: field({ label: t.templateName, required: true, value: current.name }),
    items: listEditor<ItemDraft>({
      label: t.title, addLabel: t.add, reorder: true,
      initial: current.items.map(({ startMin, endMin, ...rest }) =>
        ({ ...rest, start: formatTime(startMin), end: endMin === null ? "" : formatTime(endMin) })),
      blank: () => ({ title: "", start: "", end: "", location: "", responsibleIds: [], notes: "" }),
      fields: (item, i) => [
        input(t.activityTitle, i, "text", item.title, (v) => { item.title = v; }),
        input(t.startTime, i, "time", item.start, (v) => { item.start = v; }),
        input(t.endTime, i, "time", item.end, (v) => { item.end = v; }),
      ],
    }),
  };
  return editor({
    title: t.editTemplate, fields, back: `${LIST}/templates`, go: ctx.go,
    build: () => ({
      ...current,
      name: fields.name.input.value,
      items: fields.items.values().map(({ start, end, ...rest }) => ({ ...rest, startMin: parseTime(start), endMin: parseTime(end) })),
      updatedAt: Math.max(current.createdAt, Date.now()),
    }),
    save: (input) => saveTemplate(db, input, false, current.updatedAt),
  });
}
