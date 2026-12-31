// Drives the whole demo in a real browser against the running page (npm run demo): the story on a desktop,
// then what can go wrong, then the story again by touch on a small phone.
// Usage: node scripts/e2e.mjs [screenshot-folder]      Needs Playwright installed globally or locally.
//   E2E_URL   the page, http://127.0.0.1:4200/ unless set
//   E2E_RPC   the local chain, http://127.0.0.1:4245 unless set. The page is told to use it.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, keccak256, parseTransaction, stringToHex, toFunctionSelector } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { hardhat } from "viem/chains";
import { canonicalize, evidenceHash } from "../lib/ids.js";
const require = createRequire(import.meta.url);
let pw; try { pw = require("playwright"); } catch { pw = require(execSync("npm root -g").toString().trim() + "/playwright"); }

const URL_ = process.env.E2E_URL ?? "http://127.0.0.1:4200/", RPC = process.env.E2E_RPC ?? "http://127.0.0.1:4245";
const dir = process.argv[2];
const { abi } = JSON.parse(readFileSync(new URL("../artifacts/contracts/Faultline.sol/Faultline.json", import.meta.url), "utf8"));
const called = new Map(abi.filter((x) => x.type === "function").map((f) => [toFunctionSelector(f), f.name]));
const times = (n, ...names) => Array.from({ length: n }, () => names).flat();
const browser = await pw.chromium.launch();
let shots = 0;

/** One visitor. `txs` lists what the page sent to a pool, in order. `at` is the chain the page is told to use. */
async function visit(options, at = { chainId: 31337, rpc: RPC }) {
  const context = await browser.newContext(options), page = await context.newPage();
  const v = { context, page, at, txs: [], raw: new Set(), sent: [], said: [], problems: [], refuse: () => false, mute: () => false };
  const home = [URL_, RPC, "http://127.0.0.1"].map((u) => new URL(u).hostname);
  page.on("pageerror", (e) => v.problems.push(e.message));
  page.on("console", (m) => { v.said.push(m.text()); if (m.type() === "error") v.problems.push(m.text()); });
  page.on("request", (r) => {
    const { protocol, hostname } = new URL(r.url());
    if (/^(http|ws)/.test(protocol) && !home.includes(hostname)) v.problems.push("outside request " + r.url());
    v.sent.push(r.url() + (r.postData() ?? ""));
  });
  await page.route("**/deployment.json", (r) => r.fulfill({ json: v.at }));
  await page.route((u) => u.href.startsWith(RPC), (r) => {
    const call = r.request().postDataJSON();
    if (v.mute(call)) return; // no answer at all, not even an error
    if (v.refuse(call)) return r.abort();
    if (call?.method === "eth_sendRawTransaction" && !v.raw.has(call.params[0])) {
      v.raw.add(call.params[0]);
      const { to, data } = parseTransaction(call.params[0]), name = to && called.get(data.slice(0, 10));
      if (name) v.txs.push({ name, to, data });
    }
    return r.continue();
  });
  v.names = (from = 0) => v.txs.slice(from).map((t) => t.name);
  v.say = () => page.locator(".say p").innerText();
  v.fine = () => page.locator(".fine").innerText();
  v.idle = () => page.waitForSelector("body:not([data-busy])", { timeout: 180000 });
  v.press = async (what) => {
    if (!options.hasTouch) return page.click(what);
    await page.waitForTimeout(600); // a person does not tap twice within a double tap, which the page counts as one
    await page.tap(what);
  };
  v.act = async (name, { fails = false } = {}) => {
    await v.press(`[data-do="${name}"]`); await page.waitForTimeout(60); await v.idle();
    const t = await v.say();
    console.log(`  ${name}: ${t}`);
    assert.equal(/did not go through|stopped|Nobody agreed/.test(t), fails, t);
    return t;
  };
  v.down = () => page.locator(".col.down h3").allInnerTexts();
  v.left = () => page.locator(".figures dd").last().innerText();
  v.shot = async (name, full = false) => { if (dir) { await page.waitForTimeout(900); await page.screenshot({ path: `${dir}/${++shots}-${name}.png`, fullPage: full }); } };
  v.ask = async (who) => { await page.selectOption("select", { label: who }); await v.act("tryReading"); return page.locator("tr.yes").count(); };
  v.start = async () => { await page.goto(URL_); await page.waitForSelector('[data-do="sealFive"]:not([aria-disabled])', { timeout: 60000 });
    await page.evaluate(() => { const c = document.querySelector(".say canvas"); window.shown = []; new MutationObserver(() => window.shown.push(c.dataset.shows)).observe(c, { attributes: true, attributeFilter: ["data-shows"] }); }); };
  v.coin = () => page.evaluate(() => window.shown.splice(0)); // what the coin has shown since we last looked
  v.fits = async (when) => assert.deepEqual(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".figures dd, .answers td, .acts button")].filter((e) => e.scrollWidth > e.clientWidth).map((e) => `${e.tagName} ${e.innerText.slice(0, 30)}`)), [], `nothing sticks out sideways ${when}`);
  v.done = async () => { assert.deepEqual(v.problems, []); await context.close(); };
  return v;
}
const SEAL = [...times(5, "nominate", "admit"), ...times(5, "submit"), ...times(5, "openToVerifier", "attest"), ...times(9, "assessNext"), "report"];
const JOIN = ["nominate", "admit", ...times(5, "consent"), "submit", "openToVerifier", "attest", ...times(2, "assessNext"), "report"];

console.log("The story, on a desktop");
{
  const v = await visit({ viewport: { width: 1440, height: 1000 } }), { page } = v;
  await v.start();
  await page.evaluate(() => { document.querySelector(".say p").first = true; }); // the status line must stay the same element
  await v.shot("start", true);
  assert.match(await v.act("sealFive"), /refused Vantage Optics/);
  assert.deepEqual(v.names(), ["fund", ...SEAL], "every supplier is checked before anyone is compared");
  assert.deepEqual(await v.coin(), ["sealed0", "sealed1", "sealed2", "sealed3", "sealed4", "sealed5", "open"], "the crack closes one step per sealed list");
  await v.shot("checked");

  // The verifier's hash is salted, and each salt is at its own supplier's desk and nowhere else.
  const salts = await page.locator(".receipt").evaluateAll((all) => all.map((d) => d.querySelector("p:last-child code").textContent));
  assert.equal(new Set(salts).size, 5);
  const seen = v.txs.filter((t) => t.name === "attest");
  for (const [i, salt] of salts.entries()) {
    const names = (await page.locator(`#desk${i} input`).evaluateAll((all) => all.map((x) => x.value))).filter(Boolean).map(canonicalize);
    const supplier = `0x${seen[i].data.slice(34, 74)}`, evidence = `0x${seen[i].data.slice(74)}`;
    assert.equal(evidence, evidenceHash({ chainId: 31337, pool: seen[i].to, supplier, salt, names }), "the receipt belongs to the published hash");
    assert.notEqual(evidence, keccak256(stringToHex(names.join("\n"))));
    assert.equal((await page.content()).split(salt.slice(2)).length, 2, "a salt is on the page once");
    assert.ok(await page.locator(`#desk${i}`).evaluate((d, s) => d.textContent.includes(s), salt), "at its own desk");
  }
  const secret = () => salts.filter((s) => [...v.sent, ...v.said].some((x) => x.includes(s.slice(2))));

  assert.match(await v.act("drill"), /3 of 5 collapse.*\$200,000 of the \$400,000 committed \(50%\)/);
  assert.deepEqual(await v.down(), ["Harbor Metals", "Ilara Components", "Vantage Optics"]);
  assert.deepEqual(await v.coin(), ["loading", "broken1"], "the coin breaks when the drill does");
  await v.shot("collapse", true);
  assert.equal(await v.left(), "2 of 3");
  await page.click('[data-do="drill"]', { force: true }); await page.waitForTimeout(200); // the same slot again would only use up a drill
  assert.equal(v.names().filter((n) => n === "drill").length, 1);
  assert.match(await v.fine(), /already failed/);

  await page.click('[data-do="invite"]');
  await v.shot("newcomer");
  let from = v.txs.length;
  await v.act("join");
  assert.deepEqual(v.names(from), JOIN);
  assert.match(await v.act("drill"), /3 of 6 collapse.*\$200,000 of the \$500,000 committed \(40%, down from 50%\)/);
  assert.ok(!(await v.down()).includes("Tidewater Castings"));
  await v.shot("rerun");
  for (const [who, reads] of [["Lender", 2], ["Verifier", 4], ["Harbor Metals", 5], ["Ilara Components", 0], ["A stranger", 0]]) {
    assert.equal(await v.ask(who), reads, `${who} can read ${reads}`);
    if (who === "Lender") await v.shot("lender-reads", true);
  }
  await page.evaluate(() => scrollTo(0, 0));
  from = v.txs.length;
  assert.match(await v.act("payout"), /\$500,000 paid out\. Vantage Optics received nothing/);
  assert.deepEqual(v.names(from), ["settle", ...times(6, "claim")]);
  await v.shot("paid");
  assert.ok(await page.evaluate(() => document.querySelector(".say p").first), "the status line was never replaced");
  assert.deepEqual(secret(), [], "no salt was sent or logged");
  await v.fits("on a desktop");

  // Not scripted: change the inputs so nobody shares anything, and the outcome must change.
  await v.act("restart");
  await page.fill('[data-dep="2.0"]', "port:DEHAM");
  await page.fill('[data-dep="4.0"]', "nonsense");
  assert.equal(await page.locator(".desk .bad").count(), 1);
  from = v.txs.length;
  assert.match(await v.act("sealFive"), /Check Vantage Optics, dependency 1\. Start with a scheme.*Nothing was sent/);
  assert.equal(v.txs.length, from);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.dep), "4.0");
  await page.fill('[data-dep="4.0"]', "port:BEANR");
  assert.match(await v.say(), /look independent/, "the complaint goes once the entry is fixed");
  await v.act("sealFive");
  assert.match(await v.act("drill"), /Fewer than three collapse/);
  assert.deepEqual(await v.down(), [], "below three, no supplier learns anything either");
  await v.shot("edited-inputs");
  await page.click('[data-slot="1.0"]');
  await v.act("drill");
  await page.click('[data-slot="1.1"]');
  assert.match(await v.fine(), /last drill is kept/);
  assert.equal(await page.getAttribute('[data-do="drill"]', "aria-disabled"), "true");
  await v.done();
}

console.log("When something goes wrong");
{
  const v = await visit({ viewport: { width: 1280, height: 900 } }), { page } = v;
  await v.start();
  // The connection drops in the middle of the checks. Trying again carries on and repeats nothing.
  v.refuse = (call) => call?.method === "eth_sendRawTransaction" && v.names().filter((n) => n === "attest").length === 2;
  await v.act("sealFive", { fails: true });
  assert.deepEqual(await page.locator(".acts button").allInnerTexts(), ["Try again", "Start over"]);
  assert.ok(await page.locator('[data-dep="4.0"]').isDisabled(), "what was sealed cannot be edited");
  v.refuse = () => false;
  assert.match(await v.act("sealFive"), /refused Vantage Optics/);
  assert.deepEqual(v.names(), ["fund", ...SEAL], "nothing was sent twice");
  // A drill goes through but its answer is lost. It is read later, not run again: a pool has only three.
  v.refuse = (call) => /Receipt|TransactionByHash/.test(call?.method) && v.names().includes("drill");
  await v.act("drill", { fails: true });
  v.refuse = () => false;
  assert.match(await v.act("drill"), /3 of 5 collapse/);
  assert.equal(v.names().filter((n) => n === "drill").length, 1);
  assert.equal(await v.left(), "2 of 3");
  // The lender and the verifier slip in a member that the page does not show. Nobody may agree to that.
  const transport = http(RPC), pub = createPublicClient({ chain: hardhat, transport }), [lender, verifier, , , , , , , , extra] = Array.from({ length: 10 }, (_, i) => mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex: i }));
  for (const [account, functionName] of [[lender, "nominate"], [verifier, "admit"]]) {
    const hash = await createWalletClient({ account, chain: hardhat, transport }).writeContract({ address: v.txs.at(-1).to, abi, functionName, args: [extra.address] });
    await pub.waitForTransactionReceipt({ hash });
  }
  await page.click('[data-do="invite"]');
  const from = v.txs.length;
  assert.match(await v.act("join", { fails: true }), /Nobody agreed\. .*it has 7 members and this page shows 6/);
  assert.deepEqual(v.names(from), ["nominate", "admit"], "no consent was sent");
  await v.act("restart");
  v.problems.length = 0; // the refused requests, which the browser logs
  await v.done();
}
{
  // A reload keeps the pool, whatever the page was doing, and nothing is sent twice.
  const v = await visit({ viewport: { width: 1280, height: 900 } }), { page } = v;
  const reload = async () => { await page.waitForTimeout(150); await page.reload(); await page.waitForSelector(".acts button:not([aria-disabled])", { timeout: 60000 }); };
  const cut = async (job, last) => { // the tab is reloaded as soon as this call has gone out
    const before = v.names().length;
    await v.press(`[data-do="${job}"]`);
    while (!v.names(before).some((n, i, all) => n === last[0] && all.slice(0, i + 1).filter((x) => x === n).length === last[1])) await page.waitForTimeout(5);
    await reload();
    assert.match(await v.say(), /Your pool is still here.*carry on/i);
    assert.deepEqual(await page.locator(".acts button").allInnerTexts(), ["Carry on", "Start over"]);
    return v.act(job);
  };
  await v.start();
  assert.match(await cut("sealFive", ["submit", 3]), /refused Vantage Optics/);
  assert.deepEqual(v.names(), ["fund", ...SEAL], "sealing went on where it was");
  const told = [await v.say(), await page.locator(".ledger li").count(), await page.locator(".cols").innerText()];
  await reload();
  assert.deepEqual([await v.say(), await page.locator(".ledger li").count(), await page.locator(".cols").innerText()], told, "between two steps a reload changes nothing");
  assert.match(await cut("drill", ["drill", 1]), /3 of 5 collapse.*\(50%\)/);
  assert.equal(await v.left(), "2 of 3", "one drill was used, not two");
  await page.click('[data-do="invite"]');
  await cut("join", ["attest", 1]);
  assert.match(await v.act("drill"), /40%, down from 50%/);
  assert.match(await cut("payout", ["claim", 2]), /\$500,000 paid out\. Vantage Optics received nothing/);
  assert.deepEqual(v.names(), ["fund", ...SEAL, "drill", ...JOIN, "drill", "settle", ...times(6, "claim")], "the whole story, with four reloads, sent each call once");
  assert.equal(await page.locator(".receipt").count(), 6, "every desk still has its receipt");
  await v.act("restart"); await page.reload(); await page.waitForSelector('[data-do="sealFive"]:not([aria-disabled])');
  assert.match(await v.say(), /look independent/, "after starting over there is nothing to go back to");
  // A pool that is gone, because the local chain was started again, is forgotten.
  await page.evaluate(() => sessionStorage.setItem("faultline-visit-1", JSON.stringify({ chainId: 31337, address: `0x${"12".repeat(20)}`, names: [], log: [], suppliers: [] })));
  await reload();
  assert.match(await v.say(), /look independent/);
  await page.evaluate(() => sessionStorage.setItem("faultline-visit-1", "{nonsense")); await reload();
  assert.match(await v.say(), /look independent/);
  v.problems = v.problems.filter((p) => !/Failed to fetch|ERR_ABORTED|HTTP request failed/.test(p)); // requests that a reload cut off
  assert.deepEqual(v.problems, []);
  await v.context.close();
}
{
  // The network goes silent: neither an answer nor an error. The page has to say so by itself.
  const v = await visit({ viewport: { width: 390, height: 844 } }), { page } = v;
  await v.start();
  v.mute = () => v.names().includes("submit");
  await page.click('[data-do="sealFive"]');
  await page.waitForFunction(() => /has not answered for 1\d seconds\. Still trying/.test(document.querySelector(".fine").innerText), undefined, { timeout: 40000 });
  await v.shot("silent");
  v.mute = () => false;
  await page.waitForFunction(() => !/has not answered/.test(document.querySelector(".fine").innerText), undefined, { timeout: 40000 });
  await v.idle();
  if (/did not go through/.test(await v.say())) await v.act("sealFive");
  assert.match(await v.say(), /refused Vantage Optics/);
  assert.deepEqual(v.names(), ["fund", ...SEAL], "the pause cost nothing");
  await v.context.close();
}
{
  // A supplier that hides something among its unused slots is stopped by the verifier, on the page too.
  const v = await visit({ viewport: { width: 1280, height: 900 } }), { page } = v;
  await v.start();
  v.refuse = (call) => call?.method === "eth_sendRawTransaction" && v.names().includes("submit");
  await v.act("sealFive", { fails: true });
  v.refuse = () => false;
  await page.evaluate(() => { const was = JSON.parse(sessionStorage.getItem("faultline-visit-1")); was.suppliers[0].salt = `0x${"77".repeat(32)}`; sessionStorage.setItem("faultline-visit-1", JSON.stringify(was)); });
  await page.reload(); await page.waitForSelector('[data-do="sealFive"]:not([aria-disabled])');
  assert.match(await v.act("sealFive", { fails: true }), /The verifier stopped\. Harbor Metals submitted \d numbers? that nobody can explain/);
  assert.ok(!v.names().includes("attest"), "nothing was attested");
  await v.context.close();
}
{
  // Settings that cannot work: plain words, and nothing is sent.
  const phrase = "test test test test test test test test test test test junk";
  for (const [at, says] of [
    [{ chainId: 97, rpc: RPC, mnemonic: phrase }, /This page reached the wrong network\. It needs BNB Chain's test network, but .* a local test chain/],
    [{ chainId: 97, rpc: RPC, mnemonic: "not a phrase" }, /not set up properly\. The secret phrase .* mistake/],
    [{ chainId: 56, rpc: RPC, mnemonic: phrase }, /not set up properly\. Its settings name a network/],
  ]) {
    const v = await visit({ viewport: { width: 390, height: 844 } }, at);
    await v.page.goto(URL_); await v.page.waitForSelector('[data-do="open"]', { timeout: 60000 });
    assert.match(await v.say(), says); assert.match(await v.say(), /Nothing was sent\. Only the person who runs this page can fix it/);
    assert.equal(v.raw.size, 0);
    await v.context.close();
  }
  const v = await visit({ viewport: { width: 390, height: 844 } });
  await v.page.route("**/deployment.json", (r) => r.fulfill({ body: '{"chainId":97,', contentType: "application/json" }));
  await v.page.goto(URL_); await v.page.waitForSelector('[data-do="open"]', { timeout: 60000 });
  assert.match(await v.say(), /settings file, deployment\.json, has a typing mistake/);
  await v.context.close();
}
{
  // No chain: say what is wrong, and carry on when it is back.
  const v = await visit({ viewport: { width: 390, height: 844 } }, { chainId: 31337, rpc: "http://127.0.0.1:9" }), { page } = v;
  await page.goto(URL_); await page.waitForSelector('[data-do="open"]', { timeout: 60000 });
  assert.match(await v.say(), /No local chain is running\..*npm run demo/);
  v.at = { chainId: 31337, rpc: RPC };
  await v.act("open");
  assert.match(await v.say(), /look independent/);
  // Off the local chain the keys are public, and the page must say so wherever names are typed.
  v.at = { chainId: 97, rpc: "http://127.0.0.1:9", mnemonic: "test test test test test test test test test test test junk" };
  await page.reload(); await page.waitForSelector('[data-do="open"]', { timeout: 60000 });
  assert.match(await v.say(), /test network does not answer right now/);
  assert.match(await page.locator(".mode").innerText(), /keys are public.*Do not enter real suppliers/);
  assert.match(await page.locator(".desks .warn").innerText(), /Do not enter real suppliers/);
  assert.doesNotMatch(await page.locator("body").innerText(), /No names, no amounts|Mock mode/);
  assert.ok(!v.problems.some((p) => p.startsWith("outside")), "no outside request");
  v.problems.length = 0;
  await v.done();
}

console.log("The story, by touch on a small phone");
{
  const v = await visit({ ...pw.devices["iPhone SE"], defaultBrowserType: undefined }), { page } = v;
  const inView = (what) => page.locator(what).first().evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; });
  const strip = (to) => page.locator(".cut").evaluate((c, x) => { if (x !== undefined) c.scrollLeft = x; return Math.round(c.scrollLeft); }, to);
  await v.start();
  assert.equal(page.viewportSize().width, 320);
  await v.fits("at the start");
  assert.ok(await page.locator(".hint").isVisible(), "a hint that the strip scrolls");
  // Below 16px an iPhone zooms in, and a finger needs 44px.
  for (const f of await page.locator("input, select").evaluateAll((all) => all.map((e) => ({ tag: e.tagName, px: parseFloat(getComputedStyle(e).fontSize), high: e.offsetHeight, off: ["autocapitalize", "autocorrect", "spellcheck"].map((a) => e.getAttribute(a)).join() })))) {
    assert.ok(f.px >= 16 && f.high >= 44, JSON.stringify(f));
    if (f.tag === "INPUT") assert.equal(f.off, "off,off,false");
  }
  // A phone keyboard replaces the word it is composing. That only works while the field stays the same element.
  await page.locator('[data-dep="0.2"]').tap();
  const keyboard = await v.context.newCDPSession(page);
  for (const part of ["p", "po", "por", "port", "port:", "port:n", "port:nl", "port:nlr", "port:nlrt"]) await keyboard.send("Input.imeSetComposition", { text: part, selectionStart: part.length, selectionEnd: part.length });
  await keyboard.send("Input.insertText", { text: "port:nlrtm" });
  assert.equal(await page.inputValue('[data-dep="0.2"]'), "port:nlrtm");
  assert.equal(await page.locator("#desk0 small").last().innerText(), "port:nlrtm");
  await page.fill('[data-dep="0.2"]', "");

  // A wrong entry far down the page is named, and the page goes there.
  await page.fill('[data-dep="3.1"]', "cloud:aws/us-east1");
  await page.evaluate(() => scrollTo(0, 0));
  assert.match(await v.act("sealFive"), /Check Osei Packaging, dependency 2\. .*Did you mean us-east-1\?/);
  assert.ok(await inView('[data-dep="3.1"]')); assert.ok(await inView('[data-dep="3.1"] + small'));
  assert.equal(await page.getAttribute('[data-dep="3.1"]', "aria-invalid"), "true");
  await v.shot("phone-wrong-entry");
  await page.fill('[data-dep="3.1"]', "cloud:aws/us-east-1");
  assert.equal(await page.getAttribute('[data-dep="3.1"]', "aria-invalid"), null);

  // The strip stays where a finger left it while everything around it changes, and so does the focus.
  await page.evaluate(() => scrollTo(0, 0)); await strip(200);
  await v.act("sealFive");
  assert.equal(await strip(), 200);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.do), "drill", "the pressed button keeps the focus");
  assert.match(await v.act("drill"), /3 of 5 collapse/);
  assert.equal(await strip(), 200);
  assert.equal(await page.locator(".map .down").count(), 3, "all three are on the small map");
  assert.ok(await inView(".map"));
  await v.shot("phone-collapse", true);
  await v.press('[data-do="invite"]');
  await page.waitForTimeout(800); // it scrolls there
  assert.equal(await page.evaluate(() => document.activeElement.dataset.do), "join", "no keyboard over a field out of sight");
  assert.ok(await page.locator(".col").last().evaluate((c) => { const r = c.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), "the newcomer is in view");
  await v.act("join");
  await v.fits("with the old amount struck out");
  assert.match(await v.act("drill"), /40%, down from 50%/);

  // The answer to "Ask" appears next to it.
  await page.selectOption("select", { label: "Lender" });
  await v.press('[data-do="tryReading"]');
  assert.match(await page.locator(".heard").innerText(), /^Asking/); assert.ok(await inView(".heard")); await v.idle();
  assert.match(await page.locator(".heard").innerText(), /Lender can read 2 of these 7/);
  assert.ok(await inView(".heard")); assert.equal(await page.locator("tr.no").count(), 5);
  await v.shot("phone-lender-refused");
  v.refuse = (call) => call?.method === "eth_call"; const before = v.problems.length;
  await v.press('[data-do="tryReading"]'); await page.waitForTimeout(60); await v.idle();
  assert.match(await page.locator(".heard").innerText(), /did not go through/); assert.ok(await inView(".heard strong"));
  assert.match(await v.say(), /3 of 6 collapse/, "and the story keeps its sentence");
  v.refuse = () => false; v.problems.length = before;

  await page.evaluate(() => scrollTo(0, 0));
  assert.match(await v.act("payout"), /\$500,000 paid out/);
  assert.equal(await page.locator(".ledger li:visible").count(), 6);
  await v.press('[data-do="fold"]');
  assert.equal(await page.locator(".ledger li:visible").count(), await page.locator(".ledger li").count());
  await v.fits("at the end");
  // Red text on the page colour has to stay readable.
  const faint = await page.evaluate(() => {
    const light = (c) => c.match(/\d+/g).slice(0, 3).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((a, x, i) => a + x * [0.2126, 0.7152, 0.0722][i], 0.05);
    const page = light(getComputedStyle(document.body).backgroundColor);
    return [...document.querySelectorAll(".mode b, .plate b, .plate p, .no td:last-child, .yes td:last-child, .tag, .fine, small")].map((e) => [e.className || e.tagName, ((a, b) => Math.max(a, b) / Math.min(a, b))(page, light(getComputedStyle(e).color))]).filter(([, r]) => r < 4.5);
  });
  assert.deepEqual(faint, []);
  await v.done();
}
console.log("e2e passed");
await browser.close();
