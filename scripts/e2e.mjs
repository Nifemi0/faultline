// Drives the whole demo in a real browser against the running page (npm run demo).
// Usage: node scripts/e2e.mjs [screenshot-folder]      Needs Playwright installed globally or locally.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
const require = createRequire(import.meta.url);
let pw; try { pw = require("playwright"); } catch { pw = require(execSync("npm root -g").toString().trim() + "/playwright"); }
const dir = process.argv[2];
const browser = await pw.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const problems = [];
page.on("pageerror", (e) => problems.push(e.message));
page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
page.on("request", (r) => { const h = new URL(r.url()); if (h.protocol.startsWith("http") && h.hostname !== "127.0.0.1") problems.push("outside request " + r.url()); });
let n = 0;
const shot = async (name, full = false) => { if (dir) { await page.waitForTimeout(900); await page.screenshot({ path: `${dir}/${++n}-${name}.png`, fullPage: full }); } };
const say = () => page.locator(".say p").innerText();
const act = async (name) => { await page.click(`[data-do="${name}"]`); await page.waitForTimeout(60); await page.waitForSelector("body:not([data-busy])", { timeout: 180000 }); const t = await say(); console.log(`${name}: ${t}`); assert.ok(!t.startsWith("That did not"), t); return t; };
const down = () => page.locator(".col.down h3").allInnerTexts();

await page.goto("http://127.0.0.1:4200/");
await page.waitForSelector('[data-do="sealFive"]');
await shot("start", true);
await act("sealFive");
await shot("checked");
assert.match(await act("drill"), /3 of 5 collapse/);
assert.deepEqual(await down(), ["Harbor Metals", "Ilara Components", "Vantage Optics"]);
await shot("collapse", true);
await page.click('[data-do="invite"]');
await shot("newcomer");
await act("join");
assert.match(await act("drill"), /3 of 6 collapse/);
assert.ok(!(await down()).includes("Tidewater Castings"));
await shot("rerun");
for (const [who, reads] of [["Lender", 2], ["Harbor Metals", 5], ["A stranger", 0]]) {
  await page.selectOption("select", { label: who });
  await act("tryReading");
  assert.equal(await page.locator("tr.yes").count(), reads, `${who} can read ${reads}`);
  if (who === "Lender") await shot("lender-reads", true);
}

assert.match(await act("payout"), /\$500,000 paid out\. Vantage Optics received nothing/);
await shot("paid");

// Not scripted: change the inputs so nobody shares anything, and the outcome must change.
await act("restart");
await page.fill('[data-dep="2.0"]', "port:DEHAM");
await page.fill('[data-dep="4.0"]', "nonsense");
assert.equal(await page.locator(".desk .bad").count(), 1);
await page.fill('[data-dep="4.0"]', "port:BEANR");
await act("sealFive");
assert.match(await act("drill"), /Fewer than three collapse/);
assert.deepEqual(await down(), ["Harbor Metals"]);
await shot("edited-inputs");

await page.setViewportSize({ width: 390, height: 844 });
await shot("phone");
assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390, "no sideways scroll on a phone");
assert.deepEqual(problems, []);
console.log("e2e passed");
await browser.close();
