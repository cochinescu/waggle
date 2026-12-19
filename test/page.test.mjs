import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { onAnswer } from "../scripts/page.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

test("answers written by the page reach setup, once each", async () => {
  const DIR = mkdtempSync(join(tmpdir(), "waggle-page-")), ANS = join(DIR, "answers.jsonl"); // never the checkout's live file
  writeFileSync(ANS, "");
  const got = [];
  const stop = onAnswer((id, v) => got.push([id, v]), ANS);
  appendFileSync(ANS, JSON.stringify({ id: "q1", value: "a.com b.com" }) + "\n");
  await new Promise((r) => setTimeout(r, 1300));
  appendFileSync(ANS, JSON.stringify({ id: "q2", value: "" }) + "\n");
  await new Promise((r) => setTimeout(r, 1300));
  stop();
  rmSync(DIR, { recursive: true, force: true });
  assert.deepEqual(got, [["q1", "a.com b.com"], ["q2", ""]]);
});

test("the page server refuses other hosts, origins and bad answers", { timeout: 15_000 }, async (t) => {
  const p = spawn(process.execPath, [join(ROOT, "scripts/page.mjs"), "--demo=sites"], { stdio: ["ignore", "pipe", "inherit"] });
  t.signal.addEventListener("abort", () => p.kill(), { once: true });
  try {
    const url = await new Promise((resolve, reject) => {
      let output = "";
      p.stdout.on("data", (chunk) => {
        output += chunk;
        const match = output.match(/http:\/\/\S+(?=\r?\n)/);
        if (match) resolve(match[0]);
      });
      p.once("error", reject);
      p.once("close", (code, signal) => reject(new Error(`Setup page exited before printing its URL (${signal ?? code}).`)));
    });
    const u = new URL(url);
    assert.equal((await fetch(url)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${u.port}/s/wrongtoken/`)).status, 404);
    const post = (h, body) => fetch(url + "answer", { method: "POST", headers: { "content-type": "application/json", ...h }, body });
    assert.equal((await post({ origin: "https://evil.example" }, JSON.stringify({ id: "q1", value: "x" }))).status, 403);
    assert.equal((await post({}, "not json")).status, 400);
    assert.equal((await post({}, JSON.stringify({ id: 1, value: "x" }))).status, 400);
    assert.equal((await post({}, "null")).status, 400); // JSON, but no answer: the server stays up (below)
    assert.equal((await post({ origin: u.origin }, JSON.stringify({ id: "q1", value: "a.com" }))).status, 204);
    // long site lists: a structured array up to the real 100-site limit, with a reason when refused
    const long = Array.from({ length: 100 }, (_, i) => `site-${i}-${"x".repeat(140)}.example.com`);
    assert.equal((await post({ origin: u.origin }, JSON.stringify({ id: "q1", value: long }))).status, 204);
    const tooMany = await post({ origin: u.origin }, JSON.stringify({ id: "q1", value: [...long, "one-more.com"] }));
    assert.equal(tooMany.status, 400); assert.deepEqual(await tooMany.json(), { error: "too-many", max: 100 });
    assert.equal((await post({ origin: u.origin }, JSON.stringify({ id: "q1", value: ["a.com b.com"] }))).status, 400);
    const text = await fetch(url + "answer", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
    assert.equal(text.status, 415);
  } finally { p.kill(); }
});

// The page's own client code (the <script> in scripts/page.mjs), run against a stub document.
function client() {
  const src = readFileSync(join(ROOT, "scripts/page.mjs"), "utf8").split("\n");
  const from = src.indexOf("<script>") + 1, to = src.findIndex((l, i) => i > from && l.startsWith('document.addEventListener("click"'));
  const els = {};
  const ctx = { document: { getElementById: (id) => (els[id] ||= { innerHTML: "", textContent: "" }), title: "" }, Intl };
  vm.createContext(ctx);
  vm.runInContext(src.slice(from, to).join("\n") + ";globalThis.apply = apply; globalThis.render = render; globalThis.askHTML = askHTML;", ctx);
  return { ...ctx, els };
}
const STEPS = ["Sign in to Cloudflare", "Prepare storage", "Choose your sites", "Deploy Waggle", "Lock your console"];

test("a stopped setup leaves no question to answer on the page", () => {
  for (const [n, title, asked] of [
    [3, "Choose your sites", [{ t: "ask", id: "q1", kind: "sites", options: ["solo.example"], q: "Which should Waggle count?" }]],
    [5, "Lock your console", [{ t: "you", title: "in the browser", lines: ["Click Apply."] }, { t: "ask", id: "q2", kind: "enter", q: "Press Enter once you’ve clicked Apply", label: "I’ve clicked Apply" }]],
  ]) {
    const c = client();
    for (const e of [{ t: "run", run: "r1", steps: STEPS }, { t: "step", n, title }, ...asked]) c.apply(e);
    c.render();
    assert.match(c.els.steps.innerHTML, /data-(go|ans)=/, title); // asked: the page offers the answer
    c.apply({ t: "fail", text: "Setup was stopped (Ctrl+C). Run npm run setup again to pick up." });
    c.render();
    assert.equal(c.els.h1.textContent, "Setup stopped", title);
    assert.doesNotMatch(c.els.steps.innerHTML, /data-(go|ans)=/, title); // nobody reads an answer now
    assert.match(c.els.steps.innerHTML, /failcard/, title);
  }
});

test("the timezone question lists UTC, which the browser's own list leaves out", () => {
  const html = client().askHTML({ id: "q", kind: "tz", def: "Europe/London" });
  assert.match(html, /<option>UTC<\/option>/);
  assert.match(html, /<option selected>Europe\/London<\/option>/);
});
