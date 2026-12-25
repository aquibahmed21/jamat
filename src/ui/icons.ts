// Consistent 24x24 stroke icons. Always decorative: pair with visible text or an aria-label on the control.
const PATHS = {
  home: "M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6",
  members: "M16 20v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7M21 20v-2a4 4 0 00-3-3.9M15 3.2a3.5 3.5 0 010 6.6",
  expenses: "M4 4h16v16H4zM8 9h8M8 13h8M8 17h5",
  programme: "M4 5h16v15H4zM4 10h16M9 3v4M15 3v4",
  places: "M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11zM12 12a2.5 2.5 0 100-5 2.5 2.5 0 000 5",
  backup: "M12 3v12M7 10l5 5 5-5M4 20h16",
  plus: "M12 5v14M5 12h14",
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  delete: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12l5 5 9-10",
  warning: "M12 3l10 18H2zM12 10v5M12 18v.01",
  info: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v6M12 7.5v.01",
  back: "M19 12H5M11 6l-6 6 6 6",
  prev: "M15 6l-6 6 6 6",
  next: "M9 6l6 6-6 6",
  wallet: "M3 7a2 2 0 012-2h13v4M3 7v10a2 2 0 002 2h16V9H5a2 2 0 01-2-2zM16 14h.01",
  history: "M3 12a9 9 0 109-9 9 9 0 00-7 3.5M5 3v4h4M12 8v5l3 2",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  statement: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  map: "M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A15 15 0 013 6a2 2 0 012-2z",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4",
  food: "M7 3v8M4 3v5a3 3 0 006 0V3M7 11v10M17 3c-2 1-3 4-3 8h3v10",
  car: "M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v3M17 16v3",
  gift: "M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-2-4-7-4-5 0M12 7c2-4 7-4 5 0",
  swap: "M4 8h14l-4-4M20 16H6l4 4",
  sort: "M8 4v16M8 4L4 8M8 4l4 4M16 20V4M16 20l-4-4M16 20l4-4",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 3",
  language: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
} as const;

export type IconName = keyof typeof PATHS;
const NS = "http://www.w3.org/2000/svg";

/** Icons that point somewhere are mirrored in right-to-left layouts; the rest are not. */
const DIRECTIONAL: ReadonlySet<IconName> = new Set(["back", "prev", "next"]);

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", DIRECTIONAL.has(name) ? "icon icon-dir" : "icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", PATHS[name]);
  svg.append(path);
  return svg;
}
