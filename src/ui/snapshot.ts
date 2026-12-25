// Keeps what the user typed, their focus and scroll position while a screen is rebuilt (language change).

/** A component that owns state beyond its inputs (added rows, chips) marks its root `data-stateful`. */
export interface Stateful extends HTMLElement {
  viewState?: { get(): unknown; set(value: unknown): void };
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
interface Saved { value: string; checked: boolean; files: FileList | null }

export interface Snapshot {
  states: unknown[];
  controls: Saved[];
  focus: number;
  selection: [number, number] | null;
  scrollY: number;
}

const stateful = (root: HTMLElement) => [...root.querySelectorAll<Stateful>("[data-stateful]")];
const controls = (root: HTMLElement) =>
  [...root.querySelectorAll<Control>("input, select, textarea")].filter((c) => !c.closest("[data-stateful]"));
const focusables = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea")];

export function capture(root: HTMLElement): Snapshot {
  const active = document.activeElement as HTMLInputElement | null;
  const typing = active !== null && typeof active.selectionStart === "number";
  return {
    states: stateful(root).map((s) => s.viewState?.get()),
    controls: controls(root).map((c) => ({
      value: c.value,
      checked: c instanceof HTMLInputElement && c.checked,
      files: c instanceof HTMLInputElement && c.type === "file" ? c.files : null,
    })),
    focus: active ? focusables(root).indexOf(active) : -1,
    selection: typing ? [active.selectionStart!, active.selectionEnd!] : null,
    scrollY: window.scrollY,
  };
}

function put(c: Control, s: Saved): void {
  if (c instanceof HTMLInputElement && c.type === "file") { if (s.files) c.files = s.files; return; }
  c.value = s.value;
  if (c instanceof HTMLInputElement) c.checked = s.checked;
}

export function restore(root: HTMLElement, snap: Snapshot): void {
  stateful(root).forEach((s, i) => { if (i < snap.states.length) s.viewState?.set(snap.states[i]); });
  const list = controls(root);
  // First pass fires `change` so dependent fields show, hide and refill; the second puts every typed value back.
  list.forEach((c, i) => {
    const s = snap.controls[i];
    if (!s) return;
    put(c, s);
    if (c instanceof HTMLSelectElement || c.type === "checkbox" || (c.type === "radio" && s.checked) || c.type === "file") c.dispatchEvent(new Event("change", { bubbles: true }));
  });
  list.forEach((c, i) => { const s = snap.controls[i]; if (s && c.type !== "file") put(c, s); });
  const target = focusables(root)[snap.focus];
  if (target) {
    target.focus({ preventScroll: true });
    // Date and select controls have no text selection.
    if (snap.selection) try { (target as HTMLInputElement).setSelectionRange(...snap.selection); } catch { /* not text */ }
  }
  window.scrollTo(0, snap.scrollY);
}
