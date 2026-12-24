import { gt, getLanguage, setLanguage, loadLanguage, onLanguageChange, langMeta, LANG_META, LANGS, type Lang, type RouteKey } from "./guitext.ts";
import { el } from "./ui/dom.ts";
import { icon } from "./ui/icons.ts";
import { emptyState, errorState, loadingState } from "./ui/states.ts";
import { errorText } from "./ui/errors.ts";
import type { ViewContext } from "./features/context.ts";
import { startPwa } from "./pwa.ts";
import { button } from "./ui/button.ts";
import { confirmDialog } from "./ui/dialog.ts";
import { isDirty, setDirty } from "./ui/dirty.ts";
import { applyPendingFocus } from "./ui/focus.ts";
import { capture, restore } from "./ui/snapshot.ts";

const routes: RouteKey[] = ["home", "members", "expenses", "programme", "places", "backup"];
const title = document.getElementById("app-title") as HTMLElement;
const lang = document.getElementById("lang") as HTMLElement;
const nav = document.getElementById("nav") as HTMLElement;
const view = document.getElementById("view") as HTMLElement;
const banner = document.getElementById("banner") as HTMLElement;
const net = document.getElementById("net") as HTMLElement;

let applyUpdate: (() => void) | null = null;
let online = true;

/** "Skip to content": the first Tab stop on every page, so keyboard users can bypass the navigation. */
const skip = document.createElement("button");
skip.className = "skip";
skip.type = "button";
skip.addEventListener("click", () => view.focus());
(document.querySelector(".app") as HTMLElement).prepend(skip);

/** Update prompt and offline badge: both are redrawn on language change. */
function renderStatus(): void {
  skip.textContent = gt().common.skip;
  const t = gt().pwa;
  net.hidden = online;
  net.textContent = online ? "" : t.offline;
  banner.hidden = applyUpdate === null;
  if (applyUpdate === null) return;
  const apply = applyUpdate;
  banner.replaceChildren(el("span", { text: t.updateReady }), button({ label: t.reload, icon: "check", variant: "primary", onClick: apply }));
}

function parseHash(): { route: RouteKey | null; rest: string[] } {
  const [key = "", ...rest] = location.hash.replace(/^#\/?/, "").split("/");
  const name = key || "home";
  return { route: (routes as string[]).includes(name) ? (name as RouteKey) : null, rest };
}

function go(hash: string): void {
  if (location.hash === hash) void render();
  else location.hash = hash;
}

function renderLanguage(): void {
  const t = gt();
  const select = el("select", { class: "select", attrs: { id: "lang-select", "aria-label": t.language.label } });
  for (const l of LANGS) {
    // Each language is shown in its own script.
    const o = el("option", { text: t.language[l], attrs: { value: l } });
    o.selected = l === getLanguage();
    o.lang = LANG_META[l].tag;
    select.append(o);
  }
  select.addEventListener("change", () => setLanguage(select.value as Lang));
  lang.replaceChildren(icon("language"), select);
}

function renderNav(active: RouteKey | null): void {
  const t = gt();
  nav.setAttribute("aria-label", t.appName);
  nav.replaceChildren(
    ...routes.map((key) => {
      const a = el("a", { attrs: { href: `#/${key}` } }, icon(key), el("span", { text: t.nav[key] }));
      if (key === active) a.setAttribute("aria-current", "page");
      return a;
    }),
  );
}

type Renderer = (ctx: ViewContext) => Promise<HTMLElement>;

// Each screen's code is loaded the first time it is opened. The service worker precaches every file, so this works offline.
const renderers: Record<RouteKey, () => Promise<Renderer>> = {
  home: async () => (await import("./features/home/view.ts")).renderHome,
  members: async () => (await import("./features/members/view.ts")).renderMembers,
  expenses: async () => (await import("./features/expenses/view.ts")).renderExpenses,
  programme: async () => (await import("./features/programme/view.ts")).renderProgramme,
  places: async () => (await import("./features/places/view.ts")).renderPlaces,
  backup: async () => (await import("./features/backup/view.ts")).renderBackup,
};

/** A spinner appears only if a screen takes longer than this, so quick updates never flash. */
const SPINNER_AFTER_MS = 150;
let renderToken = 0;

async function renderView(route: RouteKey | null, rest: string[]): Promise<void> {
  const t = gt();
  const name = route ? t.nav[route] : t.states.notFound;
  document.title = `${name}${t.common.sep}${t.appName}`;
  const token = ++renderToken;
  if (!route) {
    view.replaceChildren(emptyState(name, t.states.notFoundHint, "warning"));
    return;
  }
  const spinner = setTimeout(() => { if (token === renderToken) view.replaceChildren(loadingState()); }, SPINNER_AFTER_MS);
  let content: HTMLElement;
  try {
    const renderer = await renderers[route]();
    content = await renderer({ rest, refresh: () => void render(), go });
  } catch (e) {
    content = errorState(t.states.errorTitle, errorText(e), () => void render());
  }
  clearTimeout(spinner);
  if (token !== renderToken) return;
  // A re-render replaces the element that had focus; put focus back (or on the page) instead of losing it.
  const hadFocus = view.contains(document.activeElement) && document.activeElement !== view;
  view.replaceChildren(content);
  if (!applyPendingFocus(view) && hadFocus) view.focus();
}

let currentHash = location.hash;

function render(): Promise<void> {
  setDirty(false);
  currentHash = location.hash;
  const { route, rest } = parseHash();
  const { tag, dir } = langMeta();
  document.documentElement.lang = tag;
  document.documentElement.dir = dir;
  title.textContent = gt().appName;
  renderLanguage();
  renderStatus();
  renderNav(route);
  return renderView(route, rest);
}

loadLanguage();
// Changing language rebuilds the screen in place: typed input, focus, scroll position and "unsaved" state survive.
onLanguageChange(async () => {
  const snapshot = capture(view);
  const dirty = isDirty();
  const onSelect = document.activeElement?.id === "lang-select";
  await render();
  restore(view, snapshot);
  setDirty(dirty);
  if (onSelect) document.getElementById("lang-select")?.focus();
});
let reverting = false;
window.addEventListener("hashchange", async () => {
  if (reverting) { reverting = false; return; }
  if (isDirty()) {
    // The address already changed (link, tab or Back): ask before throwing away what was typed, else go back.
    const c = gt().common;
    const ok = await confirmDialog({ title: c.discardTitle, message: c.discardText, confirmLabel: c.discard, destructive: true });
    if (!ok) { reverting = true; location.hash = currentHash; return; }
  }
  window.scrollTo(0, 0);
  view.focus({ preventScroll: true });
  await render();
});
window.addEventListener("beforeunload", (e) => { if (isDirty()) e.preventDefault(); });
void render();
startPwa({
  onUpdateReady: (apply) => { applyUpdate = apply; renderStatus(); },
  onOnlineChange: (v) => { online = v; renderStatus(); },
});
