// Shared screen building blocks, so every module lays out headers, lists and rows the same way.
import { gt, langMeta } from "../guitext.ts";
import { button, type ButtonOptions } from "./button.ts";
import { el, uid, type Child } from "./dom.ts";
import { icon, type IconName } from "./icons.ts";
import type { Stateful } from "./snapshot.ts";
import { emptyState } from "./states.ts";

/** A name or other user-entered text, isolated so it keeps its own direction. */
export const bdi = (text: string, cls = ""): HTMLElement => el("bdi", { text, class: cls });

export type Tone = "ok" | "warn" | "muted";
export const badge = (text: string, kind: Tone): HTMLElement => el("span", { class: `badge badge-${kind}`, text });

export const meta = (...children: Child[]): HTMLElement => el("div", { class: "meta" }, ...children);

export function pageHead(title: string, subtitle: Child, ...actions: Child[]): HTMLElement {
  return el("header", { class: "page-head" },
    el("div", { class: "page-title" }, el("h2", {}, bdi(title)), subtitle ? el("p", { class: "muted" }, subtitle) : null),
    el("div", { class: "page-actions" }, ...actions),
  );
}

export const addButton = (label: string, onClick: () => void): HTMLButtonElement =>
  button({ label, icon: "plus", variant: "primary", onClick });

export const backButton = (label: string, onClick: () => void): HTMLButtonElement =>
  button({ label, icon: "back", iconOnly: true, variant: "ghost", onClick });

export const notFound = (): HTMLElement => emptyState(gt().states.notFound, gt().states.notFoundHint, "warning");

/** A link that looks like a button. External links open in a new tab without a referrer. */
export function linkButton(label: string, href: string, iconName: IconName, external = false): HTMLAnchorElement {
  const a = el("a", { class: "btn btn-secondary", attrs: { href, ...(external ? { target: "_blank", rel: "noopener noreferrer" } : {}) } },
    icon(iconName), el("span", { text: label }));
  return a;
}

/** A small icon button handled by the list's one delegated listener (see `onAction`). */
export function actionButton(action: string, opts: ButtonOptions): HTMLButtonElement {
  const b = button({ variant: "ghost", iconOnly: true, ...opts });
  b.dataset.action = action;
  return b;
}

/** One click listener for a whole list: `data-action` picks the handler, the closest `data-id` names the record. */
export function onAction(root: HTMLElement, handlers: Record<string, (id: string) => void>): HTMLElement {
  root.addEventListener("click", (ev) => {
    const target = (ev.target as Element).closest<HTMLElement>("[data-action]");
    if (!target) return;
    handlers[target.dataset.action!]?.(target.closest<HTMLElement>("[data-id]")?.dataset.id ?? "");
  });
  return root;
}

const HUES = 6;

/** Initials on a steady colour, so people are recognised at a glance. Decorative: the name is always next to it. */
export function avatar(name: string): HTMLElement {
  const letters = name.trim().split(/\s+/).slice(0, 2).map((w) => Array.from(w)[0] ?? "").join("").toLocaleUpperCase(langMeta().locale);
  const hue = Array.from(name).reduce((n, ch) => n + ch.codePointAt(0)!, 0) % HUES;
  return el("span", { class: `avatar hue-${hue}`, text: letters, attrs: { "aria-hidden": "true" } });
}

/** A round icon tile used where a row is about a thing rather than a person. */
export const tile = (name: IconName, hue: number): HTMLElement => el("span", { class: `avatar hue-${hue % HUES}` }, icon(name));

export interface ItemOptions {
  id: string;
  /** When given, the whole row (except `actions`) is one link. */
  href?: string;
  leading?: Child;
  title: string;
  /** Lines under the title. */
  lines?: Child[];
  trailing?: Child[];
  /** Separate controls beside the row. */
  actions?: Child[];
  /** Extra content under the row (badges, buttons). */
  below?: Child[];
}

/** One list row: picture, title and details, value on the far side. */
export function item(o: ItemOptions): HTMLLIElement {
  const body = [
    o.leading ?? null,
    el("span", { class: "item-body" }, el("span", { class: "item-title" }, bdi(o.title)), ...(o.lines ?? []).map((l) => (l ? el("span", { class: "item-line" }, l) : null))),
    o.trailing?.length ? el("span", { class: "item-end" }, ...o.trailing) : null,
  ];
  const main = o.href
    ? el("a", { class: "item-main", attrs: { href: o.href } }, ...body, icon("next"))
    : el("div", { class: "item-main" }, ...body);
  return el("li", { class: "item", attrs: { "data-id": o.id } },
    main,
    o.actions?.length ? el("div", { class: "item-actions" }, ...o.actions) : null,
    o.below?.some(Boolean) ? el("div", { class: "item-below" }, ...o.below) : null,
  );
}

/** A divided panel of rows. */
const LONG = 50;
export const list = (rows: Node[]): HTMLElement => el("ul", { class: rows.length > LONG ? "list long" : "list" }, ...rows);

export const section = (title: string, ...children: Child[]): HTMLElement =>
  el("section", { class: "stack" }, el("h3", { class: "section-title", text: title }), ...children);

export function panel(title: string, ...children: Child[]): HTMLElement {
  return el("section", { class: "card stack" }, el("h3", { text: title }), ...children);
}

export const cell = (tag: "th" | "td", text: string, cls = ""): HTMLElement => el(tag, { text, class: cls });

export interface Searchable {
  node: HTMLElement;
  /** What the search box matches. */
  text: string;
  /** Filter chips this row belongs to. */
  tags?: readonly string[];
}

export interface Group {
  title?: string;
  /** Shown at the far end of the group heading (for example a day total). */
  note?: string;
  rows: Searchable[];
}

/**
 * Search box, optional filter chips and the grouped rows. Filtering only hides rows, so nothing is rebuilt while typing;
 * the typed text and chosen chip survive a language change.
 */
export function searchList(o: { label: string; groups: Group[]; filters?: { value: string; label: string }[] }): HTMLElement {
  const input = el("input", { class: "input search", attrs: { type: "search", placeholder: o.label, "aria-label": o.label, autocomplete: "off" } });
  const none = el("p", { class: "muted none", text: gt().common.noMatch, attrs: { role: "status" } });
  none.hidden = true;
  let filter = "";
  const chips = (o.filters?.length ? [{ value: "", label: gt().common.all }, ...o.filters] : []).map((f) => {
    const b = el("button", { class: "chip-btn", text: f.label, attrs: { type: "button", "data-value": f.value } });
    b.addEventListener("click", () => { filter = f.value; apply(); });
    return b;
  });
  const groups = o.groups.map((g) => ({
    rows: g.rows,
    node: el("section", { class: "group-block" },
      g.title ? el("h3", { class: "group-head" }, el("span", { text: g.title }), g.note ? el("span", { class: "muted", text: g.note }) : null) : null,
      list(g.rows.map((r) => r.node))),
  }));
  const fold = (s: string) => s.toLocaleLowerCase(langMeta().locale);
  function apply(): void {
    const q = fold(input.value.trim());
    let total = 0;
    for (const g of groups) {
      let shown = 0;
      for (const r of g.rows) {
        const ok = (!q || fold(r.text).includes(q)) && (!filter || (r.tags ?? []).includes(filter));
        r.node.hidden = !ok;
        if (ok) shown++;
      }
      g.node.hidden = shown === 0;
      total += shown;
    }
    none.hidden = total > 0;
    for (const b of chips) b.setAttribute("aria-pressed", String(b.dataset.value === filter));
  }
  input.addEventListener("input", apply);
  const total = o.groups.reduce((n, g) => n + g.rows.length, 0);
  const root: Stateful = el("div", { class: total > LONG ? "stack search-list long" : "stack search-list", attrs: { "data-stateful": "", id: uid("sl") } },
    el("div", { class: "search-bar" }, input, chips.length ? el("div", { class: "chip-row" }, ...chips) : null),
    ...groups.map((g) => g.node), none);
  root.viewState = {
    get: () => ({ q: input.value, filter }),
    set: (v) => { const s = v as { q: string; filter: string }; input.value = s.q; filter = s.filter; apply(); },
  };
  apply();
  return root;
}

/** One label/value pair inside a `dl.stats`. */
export function stat(label: string, value: string): HTMLElement {
  return el("div", { class: "stat" }, el("dt", { text: label }), el("dd", {}, bdi(value)));
}
