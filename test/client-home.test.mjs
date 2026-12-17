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
