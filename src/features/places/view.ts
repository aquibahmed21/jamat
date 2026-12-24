import { getDb, type Db } from "../../db/index.ts";
import { fmt, gt } from "../../guitext.ts";
import { PLACE_TYPES, VISIT_STATUSES, type Jamaat, type Member, type Mulaqaat, type Place } from "../../model/types.ts";
import { newId } from "../../model/id.ts";
import { followUps, mapUrl, parseCoordinate, plannedVisits, telHref } from "../../domain/places.ts";
import { button } from "../../ui/button.ts";
import { formatDateTime, fromInputValue, toInputValue } from "../../ui/datetime.ts";
import { alertDialog, confirmDialog } from "../../ui/dialog.ts";
import { el } from "../../ui/dom.ts";
import { editor } from "../../ui/editor.ts";
import { errorText } from "../../ui/errors.ts";
import { checkGroup, field, selectField } from "../../ui/form.ts";
import { icon } from "../../ui/icons.ts";
import { emptyState } from "../../ui/states.ts";
import { actionButton, addButton, badge, bdi, list, meta, notFound, onAction, pageHead, row, rowActions, section } from "../../ui/page.ts";
import { joinList } from "../../utils/format.ts";
import { listMembers, loadJamaat } from "../members/service.ts";
import type { ViewContext } from "../context.ts";
import { deleteMulaqaat, deletePlace, loadMulaqaat, loadPlaces, markVisitDone, savePlace, saveMulaqaat } from "./service.ts";
import { notify } from "../../ui/toast.ts";

const LIST = "#/places";
const MEET = "#/places/mulaqaat";

export async function renderPlaces(ctx: ViewContext): Promise<HTMLElement> {
  const db = await getDb();
  const places = await loadPlaces(db);
  const [part, a, b] = ctx.rest;

  if (part !== "mulaqaat") {
    if (part === "new") return placeForm(ctx, db, null);
    if (part === "edit") {
      const current = places.items.find((p) => p.id === a);
      return current ? placeForm(ctx, db, current) : notFound();
    }
    return placeList(ctx, db, places.items);
  }

  const t = gt().places;
  const { jamaat } = await loadJamaat(db);
  if (!jamaat) {
    const box = emptyState(t.noJamaatTitle, t.noJamaatHint, "places");
    box.append(button({ label: t.goMembers, onClick: () => ctx.go("#/members") }));
    return box;
  }
  const [members, meetings] = await Promise.all([listMembers(db, jamaat.id), loadMulaqaat(db, jamaat.id)]);
  if (a === "new") return meetingForm(ctx, db, jamaat, members.items, places.items, null);
  if (a === "edit") {
    const current = meetings.items.find((m) => m.id === b);
    return current ? meetingForm(ctx, db, jamaat, members.items, places.items, current) : notFound();
  }
  return meetingList(ctx, db, members.items, places.items, meetings.items);
}

function tabs(ctx: ViewContext, active: "places" | "mulaqaat"): HTMLElement {
  const t = gt().places;
  const tab = (label: string, hash: string, on: boolean) => {
    const b = button({ label, variant: on ? "primary" : "ghost", onClick: () => ctx.go(hash) });
    if (on) b.setAttribute("aria-current", "page");
    return b;
  };
  return el("div", { class: "segmented" }, tab(t.tabPlaces, LIST, active === "places"), tab(t.tabMulaqaat, MEET, active === "mulaqaat"));
}

function placeList(ctx: ViewContext, db: Db, places: Place[]): HTMLElement {
  const t = gt().places;
  const c = gt().common;

  const remove = async (id: string) => {
    const p = places.find((x) => x.id === id)!;
    const ok = await confirmDialog({
      title: t.deleteTitle, message: fmt(t.deleteText, { name: p.name }), confirmLabel: c.delete, destructive: true,
    });
    if (!ok) return;
    try { await deletePlace(db, p.id); notify(c.deleted); } catch (e) { await alertDialog(t.cannotDelete, errorText(e)); }
    ctx.refresh();
  };

  const item = (p: Place) => {
    const map = mapUrl(p);
    const tel = telHref(p.phone);
    return row(p.id, [
      el("strong", {}, bdi(p.name)),
      el("div", { class: "badges" }, badge(p.type === "other" ? p.customType : t.types[p.type], "muted")),
      p.zimmedar ? meta(fmt(c.labeled, { label: t.zimmedar, value: p.zimmedar })) : null,
      p.address ? meta(bdi(p.address)) : null,
      p.notes ? meta(bdi(p.notes)) : null,
      tel || map
        ? el("div", { class: "links" },
            tel ? el("a", { text: p.phone, attrs: { href: tel, dir: "ltr" } }) : null,
            map
              ? el("a", { class: "btn btn-secondary", attrs: { href: map, target: "_blank", rel: "noopener noreferrer" } },
                  icon("map"), el("span", { text: t.openMap }))
              : null)
        : null,
    ], rowActions(
      actionButton("edit", { label: `${c.edit}: ${p.name}`, icon: "edit" }),
      actionButton("delete", { label: `${c.delete}: ${p.name}`, icon: "delete" }),
    ));
  };

  return el("div", { class: "stack" },
    pageHead(t.title, null, tabs(ctx, "places"), addButton(t.add, () => ctx.go(`${LIST}/new`))),
    places.length === 0
      ? emptyState(t.emptyTitle, t.emptyHint, "places")
      : onAction(list(places.map(item), "cards"), { edit: (id) => ctx.go(`${LIST}/edit/${id}`), delete: (id) => void remove(id) }),
  );
}

function placeForm(ctx: ViewContext, db: Db, current: Place | null): HTMLElement {
  const t = gt().places;
  const fields = {
    name: field({ label: t.name, required: true, value: current?.name ?? "" }),
    type: selectField({
      label: t.type, required: true, value: current?.type ?? "masjid",
      options: PLACE_TYPES.map((k) => ({ value: k, label: t.types[k] })),
    }),
    customType: field({ label: t.customType, required: true, value: current?.customType ?? "" }),
    latitude: field({ label: t.latitude, hint: t.coordHint, value: current?.latitude == null ? "" : String(current.latitude) }),
    longitude: field({ label: t.longitude, value: current?.longitude == null ? "" : String(current.longitude) }),
    zimmedar: field({ label: t.zimmedar, value: current?.zimmedar ?? "" }),
    phone: field({ label: t.phone, type: "tel", value: current?.phone ?? "" }),
    address: field({ label: t.address, multiline: true, value: current?.address ?? "" }),
    notes: field({ label: t.notes, multiline: true, value: current?.notes ?? "" }),
  };
  const sync = () => { fields.customType.root.hidden = fields.type.input.value !== "other"; };
  fields.type.input.addEventListener("change", sync);
  sync();

  /** Blank -> null; text -> number when it is a strict decimal, otherwise the raw text (the validator rejects it). */
  const coord = (text: string): number | string | null => {
    const s = text.trim();
    return s === "" ? null : (parseCoordinate(s) ?? s);
  };
  const id = current?.id ?? newId();
  const createdAt = current?.createdAt ?? Date.now();
  return editor({
    title: current ? t.edit : t.add,
    fields, back: LIST, go: ctx.go,
    build: () => ({
      id,
      name: fields.name.input.value,
      type: fields.type.input.value,
      customType: fields.customType.root.hidden ? "" : fields.customType.input.value,
      latitude: coord(fields.latitude.input.value),
      longitude: coord(fields.longitude.input.value),
      zimmedar: fields.zimmedar.input.value,
      phone: fields.phone.input.value,
      address: fields.address.input.value,
      notes: fields.notes.input.value,
      createdAt, updatedAt: Math.max(createdAt, Date.now()),
    }),
    save: (input) => savePlace(db, input, current === null, current?.updatedAt),
  });
}

function meetingList(ctx: ViewContext, db: Db, members: Member[], places: Place[], meetings: Mulaqaat[]): HTMLElement {
  const t = gt().places;
  const c = gt().common;
  const now = Date.now();
  const placeName = (id: string) => places.find((p) => p.id === id)?.name ?? "";
  const personName = (id: string) => members.find((m) => m.id === id)?.name ?? "";

  const remove = async (id: string) => {
    const m = meetings.find((x) => x.id === id)!;
    const ok = await confirmDialog({
      title: t.mDeleteTitle, message: fmt(t.mDeleteText, { place: placeName(m.placeId) }), confirmLabel: c.delete, destructive: true,
    });
    if (!ok) return;
    try { await deleteMulaqaat(db, m.id); notify(c.deleted); } catch (e) { await alertDialog(t.cannotDelete, errorText(e)); }
    ctx.refresh();
  };
  const done = async (id: string) => {
    try { await markVisitDone(db, id); notify(c.saved); } catch (e) { await alertDialog(t.tabMulaqaat, errorText(e)); }
    ctx.refresh();
  };

  const item = (m: Mulaqaat) => {
    const planned = m.status === "planned";
    const follow = m.followUpAt === null ? "" : fmt(t.followUpOn, { when: formatDateTime(m.followUpAt) });
    return row(m.id, [
      el("strong", {}, bdi(placeName(m.placeId))),
      el("div", { class: "badges" },
        badge(t.statuses[m.status], planned ? "warn" : "ok"),
        planned && m.at < now ? badge(t.overdue, "warn") : null),
      meta(formatDateTime(m.at)),
      m.personIds.length > 0 ? meta(joinList(m.personIds.map(personName))) : null,
      m.notes ? meta(bdi(m.notes)) : null,
      follow ? meta(follow) : null,
      m.followUpNote ? meta(bdi(m.followUpNote)) : null,
      planned ? el("div", {}, actionButton("done", { label: t.markDone, icon: "check", iconOnly: false, variant: "secondary" })) : null,
    ], rowActions(
      actionButton("edit", { label: `${c.edit}: ${placeName(m.placeId)}`, icon: "edit" }),
      actionButton("delete", { label: `${c.delete}: ${placeName(m.placeId)}`, icon: "delete" }),
    ));
  };
  const group = (title: string, items: Mulaqaat[]) => items.length === 0 ? null : section(title,
    onAction(list(items.map(item), "cards"), {
      edit: (id) => ctx.go(`${MEET}/edit/${id}`), delete: (id) => void remove(id), done: (id) => void done(id),
    }));

  const planned = plannedVisits(meetings);
  const follow = followUps(meetings);
  const rest = meetings.filter((m) => m.status === "done" && m.followUpAt === null);
  const add = addButton(t.mAdd, () => (places.length === 0 ? void alertDialog(t.tabMulaqaat, t.mNeedPlace) : ctx.go(`${MEET}/new`)));
  return el("div", { class: "stack" },
    pageHead(t.tabMulaqaat, null, tabs(ctx, "mulaqaat"), add),
    meetings.length === 0 ? emptyState(t.mEmptyTitle, t.mEmptyHint, "members") : null,
    group(t.upcoming, planned),
    group(t.followUps, follow),
    group(t.allVisits, rest),
  );
}

function meetingForm(
  ctx: ViewContext, db: Db, jamaat: Jamaat, members: Member[], places: Place[], current: Mulaqaat | null,
): HTMLElement {
  const t = gt().places;
  const fields = {
    placeId: selectField({
      label: t.mPlace, required: true, value: current?.placeId ?? places[0]?.id,
      options: places.map((p) => ({ value: p.id, label: p.name })),
    }),
    status: selectField({
      label: t.status, required: true, value: current?.status ?? "done",
      options: VISIT_STATUSES.map((k) => ({ value: k, label: t.statuses[k] })),
    }),
    at: field({ label: t.mAt, type: "datetime-local", required: true, value: toInputValue(current?.at ?? Date.now()) }),
    followUpAt: field({ label: t.followUpAt, type: "datetime-local", value: current?.followUpAt == null ? "" : toInputValue(current.followUpAt) }),
    personIds: checkGroup({ label: t.mPeople, options: members.map((m) => ({ value: m.id, label: m.name })), selected: current?.personIds }),
    notes: field({ label: t.mNotes, multiline: true, value: current?.notes ?? "" }),
    followUpNote: field({ label: t.followUpNote, multiline: true, value: current?.followUpNote ?? "" }),
  };
  const id = current?.id ?? newId();
  const createdAt = current?.createdAt ?? Date.now();
  return editor({
    title: current ? t.mEdit : t.mAdd,
    fields, back: MEET, go: ctx.go,
    build: () => ({
      id, jamaatId: jamaat.id,
      placeId: fields.placeId.input.value,
      at: fromInputValue(fields.at.input.value),
      personIds: fields.personIds.values(),
      notes: fields.notes.input.value,
      status: fields.status.input.value,
      followUpAt: fromInputValue(fields.followUpAt.input.value),
      followUpNote: fields.followUpNote.input.value,
      createdAt, updatedAt: Math.max(createdAt, Date.now()),
    }),
    save: (input) => saveMulaqaat(db, input, current === null, current?.updatedAt),
  });
}
