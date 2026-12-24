// Shared screen building blocks, so every module lays out headers, lists and rows the same way.
import { gt } from "../guitext.ts";
import { button, type ButtonOptions } from "./button.ts";
import { el, type Child } from "./dom.ts";
import { emptyState } from "./states.ts";

/** A name or other user-entered text, isolated so it keeps its own direction. */
export const bdi = (text: string, cls = ""): HTMLElement => el("bdi", { text, class: cls });

export const badge = (text: string, kind: "ok" | "warn" | "muted"): HTMLElement => el("span", { class: `badge badge-${kind}`, text });

export const meta = (...children: Child[]): HTMLElement => el("div", { class: "meta" }, ...children);

export function pageHead(title: string, subtitle: Child, ...actions: Child[]): HTMLElement {
  return el("header", { class: "page-head" },
    el("div", { class: "page-title" }, el("h2", { text: title }), subtitle ? el("p", { class: "muted" }, subtitle) : null),
    el("div", { class: "page-actions" }, ...actions),
  );
}

export const addButton = (label: string, onClick: () => void): HTMLButtonElement =>
  button({ label, icon: "plus", variant: "primary", onClick });

export const backButton = (label: string, onClick: () => void): HTMLButtonElement =>
  button({ label, icon: "back", onClick });

export const notFound = (): HTMLElement => emptyState(gt().states.notFound, gt().states.notFoundHint, "warning");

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

export const row = (id: string, main: Child[], ...end: Child[]): HTMLLIElement =>
  el("li", { class: "row", attrs: { "data-id": id } }, el("div", { class: "row-main" }, ...main), ...end);

export const rowActions = (...children: Child[]): HTMLElement => el("div", { class: "row-actions" }, ...children);

/** `cards` lays rows out in as many columns as fit; otherwise one divided panel. */
export const list = (rows: Node[], kind: "cards" | "lines" = "lines"): HTMLElement =>
  el("ul", { class: `list list-${kind}` }, ...rows);

export function panel(title: string, ...children: Child[]): HTMLElement {
  return el("section", { class: "card stack" }, el("h3", { text: title }), ...children);
}

export const section = (title: string, ...children: Child[]): HTMLElement =>
  el("section", { class: "stack" }, el("h3", { class: "section-title", text: title }), ...children);

export const cell = (tag: "th" | "td", text: string, cls = ""): HTMLElement => el(tag, { text, class: cls });
