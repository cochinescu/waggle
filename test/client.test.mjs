// Small pure pieces of the console page script (app.js.txt ships as text), cut out and run here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const src = readFileSync(new URL("../console/client/app.js.txt", import.meta.url), "utf8");
const line = (start) => src.match(new RegExp("^ *" + start + ".*$", "m"))[0];

test("fmt never prints 1000k", () => {
  const fmt = runInNewContext(line("const fmt = ") + "\nfmt");
  assert.deepEqual([999, 1000, 9999, 10000, 999499, 999500, 999999, 1e6, 2345678].map(fmt), ["999", "1.0k", "10.0k", "10k", "999k", "1.0M", "1.0M", "1.0M", "2.3M"]);
  assert.equal(fmt(null), "–");
});

test("a running month counts its days up to today", () => {
  const days = (r) => runInNewContext(line("const dayParse = ") + "\n" + line("const rEnd = ") + "\nndays", { r });
  assert.equal(days({ first: "2026-12-01", last: "2026-12-31", today: "2026-12-17" }), 17); // was 31
  assert.equal(days({ first: "2026-11-01", last: "2026-11-30", today: "2026-11-30" }), 30);
  assert.equal(days({ first: "2026-12-11", last: "2026-12-17" }), 7);
});
