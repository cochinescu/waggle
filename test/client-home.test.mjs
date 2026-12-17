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
