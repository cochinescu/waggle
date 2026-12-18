// Small pure pieces of the console page script (app.js.txt ships as text), cut out and run here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const src = readFileSync(new URL("../console/client/app.js.txt", import.meta.url), "utf8");
const line = (start) => src.match(new RegExp("^ *" + start + ".*$", "m"))[0];

test("a site waits for its first visit only when it has never counted", () => {
  const neverSeen = runInNewContext(line("const neverSeen = ") + "\nneverSeen");
  assert.equal(neverSeen({ views: 0 }), true); // just added
  assert.equal(neverSeen({ views: 0, series: { "2026-12-16": { views: 0, visits: 0 } } }), true);
  assert.equal(neverSeen({ views: 0, series: { "2026-12-16": { views: 419, visits: 400 } } }), false); // quiet so far today: was a “waiting” card
  assert.equal(neverSeen({ views: 0, last: "2026-11-02T10:00:00Z" }), false);
  assert.equal(neverSeen({ views: 3 }), false);
});

test("a range label inside a sentence keeps a date's capitals", () => {
  const lowLabel = runInNewContext(line("const lowLabel = ") + "\nlowLabel");
  assert.deepEqual(["Today", "Last 7 days", "This month", "Last month", "10 Dec", "3–9 Dec", "October 2026"].map(lowLabel),
    ["today", "last 7 days", "this month", "last month", "10 Dec", "3–9 Dec", "October 2026"]); // were “10 dec”, “october 2026”
});

test("Settings offers UTC, Waggle's default timezone", () => {
  const zones = (list) => [...runInNewContext(line("const zones = ") + "\nzones", { Intl: { supportedValuesOf: () => list } })];
  assert.deepEqual(zones(["Europe/London", "Europe/Paris"]), ["UTC", "Europe/London", "Europe/Paris"]);
  assert.deepEqual(zones(["UTC", "Europe/London"]), ["UTC", "Europe/London"]);
});

test("after a light read, Home still waits only for the site that never counted", async () => {
  const { shapeRange } = await import("../console/src/query.js");
  const neverSeen = runInNewContext(line("const neverSeen = ") + "\nneverSeen");
  const carry = line("if \\(v\\.light && keep\\) ");
  const sites = ["a.com", "b.com", "new.com"];
  const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(4 + i).padStart(2, "0")}`); // the sparklines' 14 days up to today
  const rows = [{ site: "a.com", d: "2026-12-16", views: 419, visits: 400, people: 300, last: "2026-12-16T23:50:00Z" }, // busy yesterday, nothing yet today
    { site: "b.com", d: "2026-12-10", views: 20, visits: 18, people: 15, last: "2026-12-10T10:00:00Z" }];
  const keep = shapeRange(rows, null, sites, days, ["2026-12-17"]); // the full read
  assert.deepEqual(keep.sites.filter(neverSeen).map((s) => s.site), ["new.com"]);
  const v = { ...shapeRange([], null, sites, ["2026-12-17"]), light: true }; // ?light=1 reads today only
  runInNewContext(carry, { v, keep });
  assert.deepEqual(v.sites.filter(neverSeen).map((s) => s.site), ["new.com"]); // was all three: a.com and b.com pushed new.com off Home
  // a site's first visit in the light read still counts
  const w = { ...shapeRange([{ site: "new.com", d: "2026-12-17", views: 1, visits: 1, people: 1, last: "2026-12-17T00:02:00Z" }], null, sites, ["2026-12-17"]), light: true };
  runInNewContext(carry, { v: w, keep });
  assert.deepEqual(w.sites.filter(neverSeen).map((s) => s.site), []);
  assert.equal(w.sites.find((s) => s.site === "new.com").last, "2026-12-17T00:02:00.000Z");
});

test("on Last 7 days, a site seen only in the period before isn't waiting, after a light read too", async () => {
  const { shapeRange } = await import("../console/src/query.js");
  const neverSeen = runInNewContext(line("const neverSeen = ") + "\nneverSeen");
  const carry = line("if \\(v\\.light && keep\\) ");
  // 17 Dec, Last 7 days: the full read covers 11–17 Dec and the 7 days before; old.com was last seen 9 Dec
  const days = Array.from({ length: 7 }, (_, i) => `2026-12-${11 + i}`), sites = ["old.com", "new.com"];
  const prev = [{ site: "old.com", d: "2026-12-09", views: 1, visits: 1, people: 1, last: "2026-12-09T10:00:00Z" }];
  const keep = shapeRange([], prev, sites, days, days); // as rangeTotals shapes it: span = the range's days
  assert.equal(keep.sites.find((s) => s.site === "old.com").last, null); // the Worker sends the range's last visit only
  assert.deepEqual(keep.sites.filter(neverSeen).map((s) => s.site), ["new.com"]); // was both: “waiting for first visit” beside 1 visit before
  // the light read reads the range only, with no previous period: the full read's word carries over, light after light
  let v = { ...shapeRange([], null, sites, days), light: true };
  runInNewContext(carry, { v, keep });
  assert.deepEqual(v.sites.filter(neverSeen).map((s) => s.site), ["new.com"]);
  const w = { ...shapeRange([], null, sites, days), light: true };
  runInNewContext(carry, { v: w, keep: v });
  assert.deepEqual(w.sites.filter(neverSeen).map((s) => s.site), ["new.com"]);
  assert.equal(w.sites.find((s) => s.site === "old.com").prev, null); // still no half-fresh comparison on its card
  // old.com's own page says the same
  const wait = (me) => runInNewContext(line("const neverSeen = ") + "\n" + line("const wait = r\\.includesNow && me") + "\nwait", { r: { includesNow: true }, me, v: {}, waitCard: () => "W" });
  assert.equal(wait(keep.sites.find((s) => s.site === "old.com")), ""); // was a waiting card
  assert.equal(wait(w.sites.find((s) => s.site === "old.com")), "");
  assert.match(wait(keep.sites.find((s) => s.site === "new.com")), /W/);
});

// Visits · Today's live check, run as the page runs it, against a feed that answers like the visits query:
// rows since `since` and up to `until`, newest first (ties by site, then path), `off` rows skipped, 50 a page.
// `visits` adds to the feed on screen (more, by, seenAt); `now` is the server time a check answers with;
// `hideOn` hides the tab while that read (1, 2, …) is out, as visibilitychange aborts it.
async function livePollOver(onScreen, truth, { fail = false, visits = {}, now = "12:01:00", hideOn = 0 } = {}) {
  const i = src.indexOf("  async function livePoll()"), j = src.indexOf("  async function loadMore()");
  const T = (m, s) => `2026-12-17T${m}:${s}.000Z`;
  const L = { range: { kind: "day", to: "2026-12-17" }, visits: { rows: onScreen.slice(), until: T("12:01", "00"), ...visits } };
  const reads = [];
  const api = async (u) => {
    const p = JSON.parse(u.slice("/api/view".length)); reads.push(p);
    if (reads.length === hideOn) ctx.document.hidden = true;
    if (fail && reads.length > 1) return { ok: false };
    const rows = truth.filter((x) => x[0] >= p.since && (!p.until || x[0] <= p.until)).sort((a, b) => (a[0] !== b[0] ? (a[0] < b[0] ? 1 : -1) : a[1] + a[2] < b[1] + b[2] ? -1 : 1)).slice(+p.off || 0).slice(0, 50);
    return { ok: true, json: async () => ({ visits: { rows, until: p.until || `2026-12-17T${now}.000Z` } }) };
  };
  const ctx = { q: {}, last: L, lastHere: "here", dk: () => "here", document: { hidden: false }, reserve: async () => true, isDemo: () => false, api,
    qs: (a, b) => JSON.stringify(b), liveNext: () => {}, render: () => {}, sizes: () => {}, pingMap: () => {}, NEWROWS: new Set(), liveAC: null, AbortController, setTimeout, clearTimeout };
  runInNewContext(line("const rowKey = ") + "\n" + src.slice(i, j) + "\nthis.livePoll = livePoll;", ctx);
  await ctx.livePoll();
  return { V: L.visits, reads, ctx };
}

test("the live check marks a gap only when visits may really be missing", async () => {
  const T = (m, s) => `2026-12-17T${m}:${s}.000Z`;
  const row = (t, n) => [t, "a.com", "/p" + n, "", "DE", "desktop", "Safari", 1, "", "navigate"];
  const key = (x) => x.join("|");
  const newer = (n) => Array.from({ length: n }, (_, k) => row(T("12:00", String(59 - k).padStart(2, "0")), 10 + k));
  // 49 new rows, then 11:59:30 already on screen; a late 11:59:10 landed under it
  const shown = [row(T("11:59", "30"), 0), row(T("11:59", "00"), 1)], late = row(T("11:59", "10"), 99);
  let r = await livePollOver(shown, [...newer(49), shown[0], late, shown[1]]);
  assert.ok(r.V.rows.some((x) => key(x) === key(late)), "the late row is on screen"); // was cut, with no gap marker
  assert.equal(r.V.gapAfter, undefined);
  // 50 rows read, the oldest 10 already on screen, nothing under them: no gap, as the PR wants
  const ten = Array.from({ length: 10 }, (_, k) => row(T("11:59", String(50 - k * 2).padStart(2, "0")), 60 + k));
  r = await livePollOver(ten, [...newer(40), ...ten]);
  assert.equal(r.V.gapAfter, undefined);
  assert.equal(r.V.rows.length, 50);
  // the oldest row read is new: rows under it were not read, so the gap shows there
  const all = newer(52);
  r = await livePollOver([], all);
  assert.equal(r.V.gapAfter, key(all[49]));
  // the page under the oldest row can't be read: the gap shows, as before
  r = await livePollOver(shown, [...newer(49), shown[0], late, shown[1]], { fail: true });
  assert.equal(r.V.gapAfter, key(shown[0]));
});

const at = (ms) => new Date(Date.parse("2026-12-17T11:58:00.000Z") + ms).toISOString(); // server times, ms apart
const vrow = (t, n) => [t, "a.com", "/v" + n, "", "DE", "desktop", "Safari", 1, "", "navigate"];

test("a quiet live check adds nothing when the feed on screen is cut at 50", async () => {
  // 60 page views in the two minutes, the newest 50 on screen, the rest left to Load more; the totals count all 60
  const all = Array.from({ length: 60 }, (_, k) => vrow(at(119e3 - k * 1e3), k)); // 11:59:59 down to 11:59:00
  const r = await livePollOver(all.slice(0, 50), all, { visits: { more: true, by: [["a.com", "DE", 60, 60]] } });
  assert.equal(r.V.rows.length, 50); // was 60: the 10 under the screen were taken for new
  assert.deepEqual(r.V.by, [["a.com", "DE", 60, 60]]); // was 70 visits
  assert.equal(r.V.gapAfter, undefined);
});

test("a quiet live check doesn't count a row tied with the oldest on screen that Load more holds", async () => {
  // 51 page views in the two minutes, the 50th and 51st at one instant; the newest 50 on screen, the 51st left to Load more
  const all = Array.from({ length: 50 }, (_, k) => vrow(at(119e3 - k * 1e3), k)); // 11:59:59 down to 11:59:10
  all.push(vrow(all[49][0], 50)); // same instant as the oldest on screen, another path
  const r = await livePollOver(all.slice(0, 50), all, { visits: { more: true, by: [["a.com", "DE", 51, 51]] } });
  assert.equal(r.V.rows.length, 50); // was 51: the tied row under the screen was taken for new
  assert.deepEqual(r.V.by, [["a.com", "DE", 51, 51]]); // was 52 from 51
  assert.equal(r.V.gapAfter, undefined);
});

test("a live check keeps a late row that lands in front of the oldest on screen at its instant", async () => {
  // the newest 50 on screen, oldest /v49 at 11:59:10; one newer view lands, and a late /a at 11:59:10 that sorts before /v49
  const shown = Array.from({ length: 50 }, (_, k) => vrow(at(119e3 - k * 1e3), k));
  const fresh = vrow(at(119.5e3), 98), late = [shown[49][0], "a.com", "/a", "", "DE", "desktop", "Safari", 1, "", "navigate"];
  const r = await livePollOver(shown, [fresh, ...shown, late], { visits: { more: true, by: [["a.com", "DE", 50, 50]] } });
  const keys = r.V.rows.map((x) => x.join("|"));
  assert.ok(keys.includes(late.join("|")), "the late row is on screen"); // was dropped, and Load more skipped it and read /v49 again
  assert.equal(r.V.rows.length, 52);
  assert.deepEqual(r.V.by, [["a.com", "DE", 52, 52]]);
  // the screen holds that instant's first rows, so Load more's keyset (skip as many as are here) reads nothing shown
  assert.equal(r.V.rows.filter((x) => x[0] === late[0]).map((x) => x[2]).join(" "), "/a /v49");
  assert.equal(r.V.gapAfter, undefined);
});

test("a live check cut short by a hidden tab reads its two minutes again", async () => {
  // 49 rows on screen from 11:58:00, last read 12:00; a late 11:59:59 lands, and the tab hides during the page under the oldest row
  const shown = Array.from({ length: 49 }, (_, k) => vrow(at(96e3 - k * 2e3), k)), late = vrow(at(119e3), 99);
  const r = await livePollOver(shown, [late, ...shown], { visits: { seenAt: Date.parse(at(120e3)) }, now: "12:02:00", hideOn: 2 });
  assert.equal(r.reads.length, 2);
  assert.equal(r.V.rows.length, 49); // nothing merged while hidden
  r.ctx.document.hidden = false;
  await r.ctx.livePoll();
  assert.equal(r.reads[2].since, at(0)); // was 12:00: the cursor had moved on, and the late row was skipped
  assert.ok(r.V.rows.some((x) => x.join("|") === late.join("|")), "the late row is on screen");
});

test("the live check's page under the oldest row: a full page marks the gap, rows tied at its edge are skipped once", async () => {
  const key = (x) => x.join("|");
  const newer = (n) => Array.from({ length: n }, (_, k) => vrow(at(179e3 - k * 1e3), 10 + k)); // 12:00:59 down
  // 49 new, the oldest read on screen, then 51 late rows under it: the second page is full too, so rows may still be missing
  const A = vrow(at(90e3), 0), C = vrow(at(60e3), 1); // 11:59:30 and 11:59:00, on screen
  const lates = Array.from({ length: 51 }, (_, k) => vrow(at(70e3 + k * 100), 100 + k)); // 11:59:10.0 to 11:59:15.0
  let r = await livePollOver([A, C], [...newer(49), A, ...lates, C]);
  assert.equal(r.V.rows.length, 2 + 49 + 50);
  assert.equal(r.V.gapAfter, key(lates.slice().reverse()[49]));
  // two rows tied at the oldest instant read, both on screen: the page under them skips both, so neither comes twice
  const A2 = vrow(at(90e3), 2), late = vrow(at(70e3), 99);
  r = await livePollOver([A, A2, C], [...newer(48), A, A2, late, C], { visits: { by: [["a.com", "DE", 3, 3]] } });
  assert.equal(r.reads[1].off, 2);
  assert.equal(r.V.rows.length, 3 + 48 + 1);
  assert.equal(new Set(r.V.rows.map(key)).size, r.V.rows.length);
  assert.deepEqual(r.V.by, [["a.com", "DE", 52, 52]]); // each new row once in the totals too
  assert.equal(r.V.gapAfter, undefined);
});

const fsrc = readFileSync(new URL("../console/client/funnel-views.js.txt", import.meta.url), "utf8");
const fline = (start) => { const m = fsrc.match(new RegExp("^ *" + start + ".*$", "m")); assert.ok(m, `funnel-views.js.txt has no line starting ${start}`); return m[0]; };

test("a dated funnel step never shows more than 100% made it", () => {
  const rateOf = (tail, b) => runInNewContext(fline("const fRate = ") + "\n" + fline("const rateOf = ") + "\nrateOf", { tail, b });
  const st = { counts: [10, 6, 8], allBridge: 6 }; // 6 tracked sign-ups, 8 payments dated to the range
  assert.equal(rateOf(true, 0)({ counts: [10, 8], allBridge: 6 }, 1), 1); // was 1.33: “133% made it”
  assert.equal(rateOf(true, 1)(st, 2), 1);
  assert.equal(rateOf(true, 1)(st, 1), 0.6); // before the seam: the plain step rate
  assert.equal(rateOf(false, 2)({ counts: [10, 4, 2] }, 2), 0.5);
  // the first-funnel card's fallback, with no converted figure
  const hl = fsrc.match(/about \$\{(fPct\(p\.converted[^\n]*?\))\} made it/);
  assert.ok(hl, "funnel-views.js.txt has no “about … made it” line");
  const about = (p, first, last) => runInNewContext(fline("const fPct = ") + "\n" + hl[1], { p, first, last });
  assert.equal(about({ converted: null }, 6, 8), "100%"); // was 133%
  assert.equal(about({ converted: 0.8 }, 6, 8), "80%");
  assert.equal(about({ converted: null }, 10, 4), "40%");
});

test("Funnels' Settings button keeps the range and drops the Visits filters, as the dock does", () => {
  const ln = fline("if \\(!v\\.all\\.length\\) return ");
  const keys = [...src.slice(src.indexOf("  const LFK = ["), src.indexOf("  const MULTI = ")).matchAll(/^ {4}\["(\w+)"/gm)].map((m) => [m[1]]);
  const view = runInNewContext([line("const KEEP = "), line("const qs = "), line("const link = ")].join("\n") + `\n(v) => { ${ln} }`, { LFK: keys, URLSearchParams, esc: (s) => s, fHeader: () => "",
    page: { query: { v: "funnels", r: "7d", fc: "DE", fp: "/pricing", fid: "f1" } } });
  const dock = src.match(/\$\("#dsettings"\)\.href = (link\(\{[^}]*\}\))/);
  assert.ok(dock, "app.js.txt has no dock Settings link");
  const want = runInNewContext([line("const KEEP = "), line("const qs = "), line("const link = ")].join("\n") + "\nconst nof = Object.fromEntries(LFK.map(([k]) => [k, \"\"]));\n" + dock[1], { LFK: keys, URLSearchParams, q: { v: "funnels", r: "7d", fc: "DE", fp: "/pricing", fid: "f1" } });
  assert.equal(want, "?r=7d&v=settings&fid=f1");
  assert.match(view({ all: [] }), new RegExp(`href="${want.replace(/[?]/g, "\\?")}"`)); // was ?r=7d&v=settings&fp=%2Fpricing&fc=DE&fid=f1 (and before this PR, a fixed /?v=settings)
});

test("Home, the waiting check and the range labels go through the shared helpers", () => {
  const helpers = [line("const neverSeen = "), line("const lowLabel = ")].join("\n");
  const sites = [{ site: "a.com", views: 0, last: "2026-12-16T23:50:00Z" }, { site: "b.com", views: 0, series: { "2026-12-10": { views: 20, visits: 18 } } }, { site: "new.com", views: 0 }];
  const waiting = runInNewContext(helpers + "\n" + line("const waiting = ") + "\nwaiting", { r: { includesNow: true }, v: { sites } });
  assert.deepEqual(waiting.map((s) => s.site), ["new.com"]); // was all three: a views-only test
  const waitingNow = (list) => runInNewContext(helpers + "\n" + line("const waitingNow = ") + "\nwaitingNow()", { last: { range: { includesNow: true }, sites: list }, opened: Date.now(), WAIT_WINDOW: 6e5, testUntil: 0 });
  assert.equal(waitingNow(sites.slice(0, 2)), false); // quiet today, not new: the 600 s read, not the 30 s one
  assert.equal(waitingNow(sites), true);
  const rl = (label) => runInNewContext(helpers + "\n" + line("const r = v\\.range, tz = v\\.timezone, V = v\\.visits") + "\nrl", { v: { range: { label } }, activeF: () => [] });
  const rlow = (label) => runInNewContext(helpers + "\nconst r = { label };\n" + line("const rlow = ") + "\nrlow", { label });
  for (const f of [rl, rlow]) assert.deepEqual(["Last 7 days", "10 Dec", "October 2026"].map(f), ["last 7 days", "10 Dec", "October 2026"]);
  assert.doesNotMatch(src, /rlab\.toLowerCase\(\)|\.label\.toLowerCase\(\)/); // every range label in a sentence keeps a date's capitals
});
