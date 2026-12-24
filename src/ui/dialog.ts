import { el, uid } from "./dom.ts";
import { button } from "./button.ts";
import { gt } from "../guitext.ts";

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  /** Destructive actions use the danger style and focus Cancel first. */
  destructive?: boolean;
}

export interface Choice<T extends string> {
  value: T;
  label: string;
  variant: "primary" | "secondary" | "danger";
}

/** Native modal <dialog> with a Cancel button and one button per choice. Esc, backdrop and Cancel resolve null. */
export function choiceDialog<T extends string>(title: string, message: string | undefined, choices: readonly Choice<T>[]): Promise<T | null> {
  return new Promise((resolve) => {
    const titleId = uid("dlg-title");
    const textId = uid("dlg-text");
    let result: T | null = null;
    const cancel = button({ label: gt().common.cancel, onClick: () => dlg.close() });
    const buttons = choices.map((c) => button({ label: c.label, variant: c.variant, onClick: () => { result = c.value; dlg.close(); } }));
    // A destructive choice never gets the default focus.
    const safe = choices.some((c) => c.variant === "danger") ? cancel : buttons[0]!;
    safe.autofocus = true;

    const dlg = el("dialog", { class: "dialog", attrs: { "aria-labelledby": titleId, ...(message ? { "aria-describedby": textId } : {}) } },
      el("h2", { text: title, attrs: { id: titleId } }),
      message ? el("p", { text: message, attrs: { id: textId } }) : null,
      el("div", { class: "actions" }, cancel, ...buttons),
    );
    dlg.addEventListener("click", (ev) => { if (ev.target === dlg) dlg.close(); });
    dlg.addEventListener("close", () => { dlg.remove(); resolve(result); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

/** Resolves true only on explicit confirmation. */
export async function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  const variant = opts.destructive ? "danger" : "primary";
  const picked = await choiceDialog(opts.title, opts.message, [{ value: "ok", label: opts.confirmLabel ?? gt().common.confirm, variant }]);
  return picked === "ok";
}

/** Message-only dialog with a single OK button. */
export function alertDialog(title: string, message?: string): Promise<void> {
  return new Promise((resolve) => {
    const titleId = uid("dlg-title");
    const textId = uid("dlg-text");
    const dlg = el("dialog", { class: "dialog", attrs: { "aria-labelledby": titleId, ...(message ? { "aria-describedby": textId } : {}) } },
      el("h2", { text: title, attrs: { id: titleId } }),
      message ? el("p", { text: message, attrs: { id: textId } }) : null,
      el("div", { class: "actions" }, button({ label: gt().common.ok, variant: "primary", onClick: () => dlg.close() })),
    );
    dlg.addEventListener("close", () => { dlg.remove(); resolve(); });
    document.body.append(dlg);
    dlg.showModal();
  });
}
