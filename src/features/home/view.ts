import { getDb } from "../../db/index.ts";
import { fmt, gt } from "../../guitext.ts";
import { effectiveAmeer } from "../../domain/ameer.ts";
import { dayKey } from "../../domain/day.ts";
import { isAwayAt } from "../../domain/eligibility.ts";
import { computeBalances } from "../../domain/ledger.ts";
import { followUps, plannedVisits } from "../../domain/places.ts";
import { memberStats, programmeNow, summarizeFinance } from "../../domain/summary.ts";
import { formatRange } from "../../domain/timetable.ts";
import type { Jamaat, ProgrammeActivity } from "../../model/types.ts";
import { el, type Child } from "../../ui/dom.ts";
import { icon, type IconName } from "../../ui/icons.ts";
import { emptyState } from "../../ui/states.ts";
import { addButton, avatar, bdi, item, linkButton, list, stat } from "../../ui/page.ts";
import { formatDateTime, joinDot, money } from "../../utils/format.ts";
import { lastBackup } from "../backup/reminder.ts";
import { fundHolderId, fundStatus } from "../../domain/fund.ts";
import { listMembers, loadJamaat } from "../members/service.ts";
import { periodText } from "../members/view.ts";
import { loadMulaqaat, loadPlaces } from "../places/service.ts";
import { loadProgramme } from "../programme/service.ts";
import type { ViewContext } from "../context.ts";

const DAY_MS = 86_400_000;

function card(title: string, href: string | null, cls: string, ...body: Child[]): HTMLElement {
  return el("section", { class: `card ${cls}` },
    el("h3", { class: "card-title" }, href ? el("a", { attrs: { href } }, el("span", { text: title }), icon("next")) : el("span", { text: title })),
    ...body,
  );
}

const quick = (label: string, iconName: IconName, href: string): HTMLElement =>
  el("a", { class: "quick", attrs: { href } }, el("span", { class: "quick-icon" }, icon(iconName)), el("span", { text: label }));

/** "Day 3 of 7" with a progress bar, from the Jamaat's dates. */
function progress(jamaat: Jamaat, now: number): HTMLElement | null {
  const t = gt().home;
  if (now < jamaat.startAt) return null;
  const day = Math.floor((now - jamaat.startAt) / DAY_MS) + 1;
  if (jamaat.endAt === null) return el("p", { class: "hero-day", text: fmt(t.dayN, { n: day }) });
  const total = Math.max(1, Math.ceil((jamaat.endAt - jamaat.startAt) / DAY_MS));
  const bar = el("progress", { class: "hero-bar", attrs: { max: String(total), value: String(Math.min(day, total)) } });
  const label = fmt(t.dayOf, { n: Math.min(day, total), total });
  bar.setAttribute("aria-label", label);
  return el("div", { class: "hero-progress" }, el("p", { class: "hero-day", text: label }), bar);
}

export async function renderHome(ctx: ViewContext): Promise<HTMLElement> {
  const t = gt().home;
  const db = await getDb();
  const { jamaat } = await loadJamaat(db);
  if (!jamaat) {
    const box = emptyState(t.noJamaatTitle, t.noJamaatHint, "home");
    box.append(addButton(gt().members.createJamaat, () => ctx.go("#/members/jamaat")));
    return box;
  }

  const nowDate = new Date();
  const now = nowDate.getTime();
  const [members, appointments, expenses, programme, places, meetings] = await Promise.all([
    listMembers(db, jamaat.id),
    db.appointments.listBy("jamaatId", jamaat.id),
    db.expenses.listBy("jamaatId", jamaat.id),
    loadProgramme(db, jamaat.id, dayKey(now)),
    loadPlaces(db),
    loadMulaqaat(db, jamaat.id),
  ]);

  const ms = memberStats(members.items, now);
  const eff = effectiveAmeer(appointments.items, now);
  const ameerName = members.items.find((m) => m.id === eff?.memberId)?.name;
  const fin = summarizeFinance(expenses.items, members.items);
  const balances = computeBalances(expenses.items, members.items);
  const pot = fundStatus(expenses.items);
  const holderId = fundHolderId(jamaat, appointments.items, now);
  const holderName = members.items.find((m) => m.id === holderId)?.name;
  const prog = programmeNow(programme.items, nowDate.getHours() * 60 + nowDate.getMinutes());
  const placeName = (id: string) => places.items.find((p) => p.id === id)?.name ?? "";
  const planned = plannedVisits(meetings.items)[0];
  const latest = meetings.items.find((m) => m.status === "done");
  const visit = (m: { placeId: string; at: number }) => joinDot(placeName(m.placeId), formatDateTime(m.at));

  const slot = (label: string, a: ProgrammeActivity | null, none: string, live: boolean) =>
    el("div", { class: live && a ? "now-slot live" : "now-slot" },
      el("span", { class: "now-label", text: label }),
      a ? el("strong", {}, bdi(a.title)) : el("span", { class: "muted", text: none }),
      a ? el("span", { class: "muted small", text: formatRange(a), attrs: { dir: "ltr" } }) : null,
    );

  const attention: { href: string; iconName: IconName; text: string }[] = [];
  if (fin.problemRecords > 0) attention.push({ href: "#/expenses/balances", iconName: "warning", text: fmt(t.attention, { n: fin.problemRecords }) });
  const away = members.items.filter((m) => isAwayAt(m, now)).length;
  if (away > 0) attention.push({ href: "#/members", iconName: "members", text: fmt(t.awayNow, { n: away }) });
  for (const m of followUps(meetings.items).filter((x) => x.followUpAt! <= now + 2 * DAY_MS).slice(0, 2)) {
    attention.push({ href: "#/places/mulaqaat", iconName: "places", text: joinDot(fmt(t.followUp, { place: placeName(m.placeId) }), formatDateTime(m.followUpAt!)) });
  }
  const saved = lastBackup();
  if (saved === null) attention.push({ href: "#/backup", iconName: "backup", text: t.noBackup });
  else if (now - saved > 3 * DAY_MS) attention.push({ href: "#/backup", iconName: "backup", text: fmt(t.oldBackup, { when: formatDateTime(saved) }) });

  // The three largest open balances, so settling up starts from here.
  const top = members.items
    .map((m) => ({ m, paise: balances.get(m.id) ?? 0 }))
    .filter((x) => x.paise !== 0)
    .sort((a, b) => Math.abs(b.paise) - Math.abs(a.paise))
    .slice(0, 3);

  return el("div", { class: "home" },
    el("header", { class: "hero" },
      el("div", { class: "hero-main" },
        el("h2", {}, bdi(jamaat.name)),
        el("p", { class: "hero-sub", text: periodText(jamaat) }),
        progress(jamaat, now),
      ),
      el("dl", { class: "hero-facts" },
        stat(t.ameer, ameerName ?? t.noAmeer),
        stat(t.presentNow, `${ms.present} ${fmt(t.ofTotal, { total: ms.total })}`)),
    ),
    el("nav", { class: "quick-row", attrs: { "aria-label": t.quickTitle } },
      quick(t.quickExpense, "expenses", "#/expenses/new"),
      quick(t.quickActivity, "programme", "#/programme/new"),
      quick(t.quickMember, "members", "#/members/new"),
      quick(t.quickVisit, "places", "#/places/mulaqaat/new"),
    ),
    el("div", { class: "home-grid" },
      card(gt().nav.programme, "#/programme", "home-now",
        programme.items.length === 0
          ? el("p", { class: "muted", text: t.noProgramme })
          : el("div", { class: "now-grid" },
              slot(t.now, prog.current[0] ?? null, t.nothingNow, true),
              slot(t.next, prog.next, t.nothingNext, false)),
      ),
      card(t.money, "#/expenses", "home-money",
        el("p", { class: "money-big" }, bdi(money(pot.cashPaise))),
        el("p", { class: "muted small", text: joinDot(gt().collect.inHand, holderName ?? t.noAmeer) }),
        el("p", {}, linkButton(gt().collect.action, "#/expenses/collect", "wallet")),
        el("dl", { class: "stats" },
          stat(t.totalCost, money(fin.costPaise)),
          stat(t.outstanding, money(fin.outstandingPaise)),
          stat(t.owedToMembers, money(fin.owedToMembersPaise)),
          stat(t.contributions, money(fin.contributionsPaise)),
          stat(t.advancesHeld, money(fin.advancesHeldPaise))),
        top.length === 0 ? null : list(top.map(({ m, paise }) => item({
          id: m.id, href: `#/members/statement/${m.id}`, leading: avatar(m.name), title: m.name,
          lines: [paise > 0 ? gt().ledger.owed : gt().ledger.owes],
          trailing: [bdi(money(Math.abs(paise)), paise > 0 ? "amount pos" : "amount neg")],
        }))),
      ),
      card(t.attentionTitle, null, "home-attention",
        attention.length === 0
          ? el("p", { class: "all-clear" }, icon("check"), el("span", { text: t.allClear }))
          : el("ul", { class: "attention" }, ...attention.map((a) =>
              el("li", {}, el("a", { attrs: { href: a.href } }, icon(a.iconName), el("span", {}, bdi(a.text)), icon("next"))))),
      ),
      card(gt().nav.places, "#/places", "home-places",
        el("dl", { class: "stats" },
          stat(t.placesCount, String(places.items.length)),
          stat(t.mulaqaatCount, String(meetings.items.length)),
          stat(t.lastMulaqaat, latest ? visit(latest) : t.none),
          stat(t.nextVisit, planned ? visit(planned) : t.none)),
      ),
    ),
  );
}
