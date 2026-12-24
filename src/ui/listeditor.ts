import { gt } from "../guitext.ts";
import { button } from "./button.ts";
import { el, uid } from "./dom.ts";
import type { Errorable } from "./form.ts";
import type { Stateful } from "./snapshot.ts";

export interface ListEditor<T> extends Errorable {
  values(): T[];
}

export interface ListEditorOptions<T> {
  label: string;
  hint?: string;
  addLabel: string;
  initial: readonly T[];
  blank(): T;
  /** Inputs for one item; they write straight into `item`. */
  fields(item: T, index: number): HTMLElement[];
  reorder?: boolean;
}

/** A field holding a list of small records that can be added, removed and (optionally) moved. */
export function listEditor<T extends object>(o: ListEditorOptions<T>): ListEditor<T> {
  const c = gt().common;
  const id = uid("le");
  let items = o.initial.map((x) => ({ ...x }));
  const list = el("ul", { class: "edit-list" });
  const error = el("div", { class: "error-text", attrs: { role: "alert" } });
  error.hidden = true;

  const changed = () => { draw(); root.dispatchEvent(new Event("input", { bubbles: true })); };
  const move = (i: number, by: number) => {
    const [item] = items.splice(i, 1);
    items.splice(i + by, 0, item!);
    changed();
  };
  const tool = (label: string, i: number, icon: "up" | "down" | "close", off: boolean, run: () => void) => {
    const b = button({ label: `${label} ${i + 1}`, icon, iconOnly: true, variant: "ghost", onClick: run });
    b.disabled = off;
    return b;
  };
  const draw = () => {
    list.replaceChildren(...items.map((item, i) =>
      el("li", { class: "edit-item" },
        el("div", { class: "edit-fields" }, ...o.fields(item, i)),
        el("div", { class: "row-actions" },
          o.reorder ? tool(c.moveUp, i, "up", i === 0, () => move(i, -1)) : null,
          o.reorder ? tool(c.moveDown, i, "down", i === items.length - 1, () => move(i, 1)) : null,
          tool(c.remove, i, "close", false, () => { items.splice(i, 1); changed(); }),
        ),
      )));
  };

  const add = button({ label: o.addLabel, icon: "plus", onClick: () => { items.push(o.blank()); changed(); } });
  const root: Stateful = el("fieldset", { class: "field group wide", attrs: { "data-stateful": "", "aria-describedby": `${id}-hint` } },
    el("legend", { text: o.label }),
    el("div", { class: "hint", text: o.hint ?? "", attrs: { id: `${id}-hint` } }),
    list, el("div", {}, add), error,
  );
  root.viewState = {
    get: () => items.map((x) => ({ ...x })),
    set: (v) => { items = v as T[]; draw(); },
  };
  draw();
  return {
    root,
    focus: () => (list.querySelector<HTMLElement>("input") ?? add).focus(),
    values: () => items.map((x) => ({ ...x })),
    setError(message) {
      error.hidden = message === null;
      error.textContent = message ?? "";
    },
  };
}
