import { getDb } from "../../db/index.ts";
import { fmt, gt } from "../../guitext.ts";
import { effectiveAmeer } from "../../domain/ameer.ts";
import { dayKey } from "../../domain/day.ts";
import { plannedVisits } from "../../domain/places.ts";
import { memberStats, programmeNow, summarizeFinance } from "../../domain/summary.ts";
import { formatRange } from "../../domain/timetable.ts";
import { el, type Child } from "../../ui/dom.ts";
import { icon, type IconName } from "../../ui/icons.ts";
import { emptyState } from "../../ui/states.ts";
import { addButton, bdi } from "../../ui/page.ts";
import { formatDateTime, joinDot, money } from "../../utils/format.ts";
import { listMembers, loadJamaat } from "../members/service.ts";
import { periodText } from "../members/view.ts";
import { stat } from "../members/statement.ts";
import { loadMulaqaat, loadPlaces } from "../places/service.ts";
import { loadProgramme } from "../programme/service.ts";
import type { ViewContext } from "../context.ts";

function card(title: string, iconName: IconName, href: string, ...body: Child[]): HTMLElement {
  return el("section", { class: "card summary" },
    el("h3", {}, icon(iconName), el("a", { text: title, attrs: { href } })),
    ...body,
  );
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
  const ameer = effectiveAmeer(appointments.items, now);
  const ameerName = members.items.find((m) => m.id === ameer?.memberId)?.name;
  const fin = summarizeFinance(expenses.items, members.items);
  const prog = programmeNow(programme.items, nowDate.getHours() * 60 + nowDate.getMinutes());
  const label = (a: { title: string; startMin: number; endMin: number | null }) => `${formatRange(a)} ${a.title}`;
  const placeName = (id: string) => places.items.find((p) => p.id === id)?.name ?? "";
  const latest = meetings.items.find((m) => m.status === "done");
  const planned = plannedVisits(meetings.items)[0];
  const visit = (m: { placeId: string; at: number }) => joinDot(placeName(m.placeId), formatDateTime(m.at));

  return el("div", { class: "stack" },
    el("header", { class: "card hero" },
      el("div", {}, el("h2", {}, bdi(jamaat.name)), el("p", { class: "muted", text: periodText(jamaat) })),
      el("dl", { class: "hero-facts" },
        stat(t.ameer, ameerName ?? t.noAmeer),
        stat(t.presentNow, `${ms.present} ${fmt(t.ofTotal, { total: ms.total })}`)),
    ),
    el("div", { class: "grid" },
      card(gt().nav.expenses, "expenses", "#/expenses",
        el("dl", { class: "stats" },
          stat(t.totalCost, money(fin.costPaise)),
          stat(t.outstanding, money(fin.outstandingPaise)),
          stat(t.owedToMembers, money(fin.owedToMembersPaise)),
          stat(t.contributions, money(fin.contributionsPaise)),
          stat(t.advancesHeld, money(fin.advancesHeldPaise)),
        ),
        el("p", { class: "muted small", text: fmt(t.records, { n: fin.recordCount }) }),
        fin.problemRecords > 0 ? el("p", { class: "error-text", text: fmt(t.attention, { n: fin.problemRecords }), attrs: { role: "status" } }) : null,
      ),
      card(gt().nav.programme, "programme", "#/programme",
        programme.items.length === 0
          ? el("p", { class: "muted", text: t.noProgramme })
          : el("dl", { class: "stats single" },
              stat(t.now, prog.current.length > 0 ? prog.current.map(label).join(gt().common.listSep) : t.nothingNow),
              stat(t.next, prog.next ? label(prog.next) : t.nothingNext),
            ),
      ),
      card(gt().nav.members, "members", "#/members",
        el("dl", { class: "stats" },
          stat(t.presentNow, `${ms.present} ${fmt(t.ofTotal, { total: ms.total })}`),
          stat(t.away, String(ms.away)),
          stat(t.left, String(ms.left)),
          ms.notYetJoined > 0 ? stat(t.notYet, String(ms.notYetJoined)) : null,
        ),
      ),
      card(gt().nav.places, "places", "#/places",
        el("dl", { class: "stats" },
          stat(t.placesCount, String(places.items.length)),
          stat(t.mulaqaatCount, String(meetings.items.length)),
          stat(t.lastMulaqaat, latest ? visit(latest) : t.none),
          stat(t.nextVisit, planned ? visit(planned) : t.none),
        ),
      ),
    ),
  );
}
