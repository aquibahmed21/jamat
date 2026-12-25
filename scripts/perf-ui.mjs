// Screen timings in headless Chrome with a slowed CPU and a large synthetic data set. Informational: it never fails on
// a number. Usage: npm run build && npm run perf:ui      (PERF_CPU=6 to slow the CPU more; CHROME=/path to override)
import { startBrowser } from "./lib/browser.mjs";

const RATE = Number(process.env.PERF_CPU) || 4;
const MEMBERS = 40, EXPENSES = 600, RUNS = 5;
const browser = await startBrowser({ appPort: Number(process.env.PERF_PORT) || 8093, cdpPort: Number(process.env.PERF_CDP_PORT) || 9335 }).catch((e) => {
  console.error(e.message);
  process.exit(2);
});
if (!browser) { console.log("perf:ui SKIPPED (no Chrome/Chromium found; set CHROME=...)"); process.exit(0); }
const { run, send } = browser;
process.on("exit", () => browser.close());

await browser.fresh();
await run(`
  const m = (p) => import(location.origin + '/jamat/src/' + p);
  const { getDb } = await m('db/index.js'); const { gt } = await m('guitext.js'); const { dayKey } = await m('domain/day.js');
  const prog = await m('features/programme/service.js');
  const db = await getDb(); const now = Date.now(), H = 3600e3, st = { createdAt: now - 500*H, updatedAt: now - 500*H };
  await db.jamaats.add({ id: 'jam1', name: 'Perf Jamaat', startAt: now - 400*H, endAt: now + 400*H, notes: '', ...st });
  const ids = Array.from({ length: ${MEMBERS} }, (_, i) => 'mem' + i);
  await db.batch(ids.map((id, i) => db.members.addOp({ id, jamaatId: 'jam1', name: 'Member ' + i, phone: '', joinAt: now - 390*H, leaveAt: null, absences: [], notes: '', ...st })));
  await db.batch(Array.from({ length: ${EXPENSES} }, (_, i) => db.expenses.addOp({
    id: 'ex' + i, jamaatId: 'jam1', category: i % 3 === 0 ? 'food' : 'general', date: now - (${EXPENSES} - i) * H / 2, description: 'Synthetic expense ' + i,
    amountPaise: 1000 + i, paymentSource: 'member', payerId: ids[i % ids.length], counterpartyId: null, linkedExpenseId: null, participantIds: ids,
    foodBasis: i % 3 === 0 ? 'meal' : null, treatKind: null, vehicle: null, transportCost: null, mealTimes: i % 3 === 0 ? [now - 10*H] : [], periodFrom: null, periodTo: null, ...st })));
  await prog.addStandardProgramme(db, 'jam1', gt().programme.presets, [], dayKey(now));
  return true`);

await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send("Emulation.setCPUThrottlingRate", { rate: RATE });

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
/** Time until the screen's content is in the page (the loading spinner does not count). */
const timed = (action) => run(`
  const view = document.getElementById('view');
  const t0 = performance.now();
  await new Promise((resolve, reject) => {
    const done = () => { if (view.querySelector('h2, h3') && !view.querySelector('.spinner')) { o.disconnect(); resolve(); } };
    const o = new MutationObserver(done); o.observe(view, { childList: true, subtree: true });
    setTimeout(() => reject(new Error('screen did not render')), 30000);
    ${action};
  });
  view.getBoundingClientRect(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  return performance.now() - t0;`);

const results = [];
for (const route of ["#/", "#/members", "#/expenses", "#/expenses/balances", "#/members/statement/mem0", "#/programme", "#/places", "#/backup"]) {
  const times = [];
  for (let i = 0; i < RUNS; i++) {
    await run("location.hash = '#/nonexistent'; await w(400)");
    times.push(await timed(`location.hash = '${route}'`));
  }
  results.push([`open ${route}`, median(times)]);
}
await run("location.hash = '#/programme'; await w(2500); await click('Reorder')");
const moves = [];
for (let i = 0; i < RUNS; i++) {
  moves.push(await timed("[...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '').startsWith('Move down: ')).click()"));
  await run("await w(800)");
}
results.push(["move an activity down", median(moves)]);

await browser.fresh("#/");
const load = await run(`await w(1500); const n = performance.getEntriesByType('navigation')[0];
  return { dom: n.domContentLoadedEventEnd, scripts: performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.js')).length }`);
await send("Emulation.setCPUThrottlingRate", { rate: 1 });

console.log(`CPU slowed ${RATE}x, 390x844, ${MEMBERS} members, ${EXPENSES} expenses, median of ${RUNS}`);
for (const [name, ms] of results) console.log(`${name.padEnd(34)} ${Math.round(ms)} ms`);
console.log(`${"reload home: DOMContentLoaded".padEnd(34)} ${Math.round(load.dom)} ms (${load.scripts} script files)`);
if (browser.pageErrors.length) { console.log("page errors: " + browser.pageErrors.join(" | ")); process.exitCode = 1; }
await browser.close();
