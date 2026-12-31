// Plays a whole pool on the pool app (/app/) with eight separate browsers, each with a wallet of its own: a
// lender, a verifier, five suppliers and a stranger. The wallets are simulated: they speak the same protocol
// as a wallet extension (EIP-6963 and EIP-1193), sign with a real key, and can say no.
// Usage: npm run demo, then node scripts/e2e-app.mjs [screenshot-folder]
//   E2E_URL   the app, http://127.0.0.1:4200/app/ unless set          E2E_PORT   the local chain's port, 4245 unless set
//   AXE       a path to axe.min.js, to check every screen for accessibility as well
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, decodeFunctionData, http, toHex } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { hardhat } from "viem/chains";
const require = createRequire(import.meta.url);
let pw; try { pw = require("playwright"); } catch { pw = require(execSync("npm root -g").toString().trim() + "/playwright"); }

const PORT = process.env.E2E_PORT ?? "4245", RPC = `http://127.0.0.1:${PORT}`, HOME = `${process.env.E2E_URL ?? "http://127.0.0.1:4200/app/"}?port=${PORT}`;
const dir = process.argv[2], axe = process.env.AXE && readFileSync(process.env.AXE, "utf8");
const { abi } = JSON.parse(readFileSync(new URL("../artifacts/contracts/Faultline.sol/Faultline.json", import.meta.url), "utf8"));
const pub = createPublicClient({ chain: hardhat, transport: http(RPC), pollingInterval: 50 });
const browser = await pw.chromium.launch(), problems = [], everyone = [];
const SCALE = { deviceScaleFactor: Number(process.env.SCALE ?? 1) };
const PHONE = { ...SCALE, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, SMALL = { ...SCALE, viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true }, DESK = { ...SCALE, viewport: { width: 1280, height: 900 } };
let shots = 0;

/** What a wallet extension puts into the page. `ask` leads to this script, where the key is. */
const inject = () => {
  const on = {}, provider = {
    request: async ({ method, params }) => { const r = await window.walletAsk(method, params ?? []); if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code }); return r.ok; },
    on: (e, f) => { (on[e] ??= []).push(f); },
  };
  window.walletSays = (e, x) => (on[e] ?? []).forEach((f) => f(x));
  const icon = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'/>";
  const announce = () => dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "1", rdns: "test.wallet", name: "Test Wallet", icon }, provider }) }));
  addEventListener("eip6963:requestProvider", announce); announce();
};
async function person(name, index, options = DESK) {
  const context = await browser.newContext({ ...options, permissions: ["clipboard-read", "clipboard-write"] }), page = await context.newPage();
  const v = { name, page, context, account: mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex: index }), chain: 1, knows: [1], refuse: 0, sent: [], asked: [], open: false, mute: false };
  v.address = v.account.address; everyone.push(v);
  const no = (code, message) => ({ error: { code, message } });
  await page.exposeFunction("walletAsk", async (method, params) => {
    const signer = createWalletClient({ account: v.account, chain: hardhat, transport: http(RPC) });
    const prompt = () => { v.asked.push(method); if (v.refuse > 0 && !--v.refuse) return true; };
    if (method === "eth_accounts") return { ok: v.open ? [v.address] : [] };
    if (method === "eth_chainId") return { ok: toHex(v.chain) };
    if (method === "eth_requestAccounts") { if (prompt()) return no(4001, "User rejected the request."); v.open = true; return { ok: [v.address] }; }
    if (method === "wallet_switchEthereumChain") { const id = Number(params[0].chainId); if (!v.knows.includes(id)) return no(4902, "Unrecognized chain ID"); v.chain = id; return { ok: null }; }
    if (method === "wallet_addEthereumChain") { if (prompt()) return no(4001, "User rejected the request."); v.knows.push(Number(params[0].chainId)); return { ok: null }; }
    if (v.chain !== 31337) return no(-32603, "wrong chain");
    if (method === "eth_sendTransaction") {
      if (prompt()) return no(4001, "MetaMask Tx Signature: User denied transaction signature.");
      const { to, data, gas } = params[0]; let fn = "deploy"; try { fn = decodeFunctionData({ abi, data }).functionName; } catch { if (to) fn = "token"; }
      v.sent.push(fn); if (fn === v.hush) v.mute = true; // from here on the page hears nothing about it
      return { ok: await signer.sendTransaction({ to, data, gas: gas && BigInt(gas) }) };
    }
    if (method === "eth_signTypedData_v4") { if (prompt()) return no(4001, "User rejected the request."); assert.equal(params[0].toLowerCase(), v.address.toLowerCase()); const { domain, types, primaryType, message } = JSON.parse(params[1]); delete types.EIP712Domain; return { ok: await v.account.signTypedData({ domain, types, primaryType, message }) }; }
    try { return { ok: await pub.request({ method, params }) }; } catch (e) { return no(e.code ?? -32603, e.message); }
  });
  await page.addInitScript(inject);
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && problems.push(`${name}: ${m.text()}`));
  page.on("request", (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && u.hostname !== "127.0.0.1") problems.push(`${name}: outside request ${u.host}`); });
  await page.route((u) => u.href.startsWith(RPC), (r) => (v.mute && /eth_getTransactionReceipt/.test(r.request().postData() ?? "") ? undefined : r.continue()));
  return v;
}
const idle = (v) => v.page.waitForFunction(() => !document.querySelector(".toast .dots"), null, { timeout: 90000 });
const toast = (v) => v.page.locator(".toast [role=status]").innerText();
const lead = (v) => v.page.locator(".lead").innerText();
const sees = (v, text) => v.page.waitForFunction((t) => document.querySelector("main").innerText.includes(t), text, { timeout: 15000 }).catch(() => { throw new Error(`${v.name} does not see "${text}"`); });
const fill = (v, name, text) => v.page.fill(`[data-f="${name}"]`, text);
/** Presses a button and gives back what the page says afterwards. */
async function press(v, name, arg) {
  const b = v.page.locator(`[data-do="${name}"]${arg === undefined ? "" : `[data-arg="${arg}"]`}`).first();
  await b.waitFor({ timeout: 15000 }); await idle(v); await b.click(); await v.page.waitForTimeout(60); await idle(v);
  return toast(v);
}
/** A picture, and what is wrong with the layout and the markup at this moment. */
async function look(v, name) {
  await v.page.evaluate(() => scrollTo(0, 0));
  const bad = await v.page.evaluate(() => {
    const out = [], w = document.documentElement;
    if (w.scrollWidth > w.clientWidth) out.push(`wider than the screen by ${w.scrollWidth - w.clientWidth}`);
    if (matchMedia("(pointer: coarse)").matches) for (const b of document.querySelectorAll("button, a.quiet, input:not([type=checkbox]), select")) { const r = b.getBoundingClientRect(); if (r.height && r.height < 43.5) out.push(`low: ${b.textContent || b.dataset.f} ${r.height}`); }
    return out;
  });
  if (axe) { await v.page.evaluate(axe); const r = await v.page.evaluate(() => window.axe.run()); for (const x of r.violations) bad.push(`axe ${x.id}: ${x.nodes[0].target} ${x.nodes[0].failureSummary?.slice(0, 160)}`); }
  bad.forEach((b) => problems.push(`${v.name} at ${name}: ${b}`));
  if (dir) await v.page.screenshot({ path: `${dir}/${String(++shots).padStart(2, "0")}-${name}.png`, fullPage: true, style: ".toast{position:static}" }); // the message at its place in the page, not over it
}
const connect = async (v, url) => { await v.page.goto(url); return press(v, "connect"); };
const ok = (t) => console.log(`ok  ${t}`);

const lender = await person("lender", 10), verifier = await person("verifier", 11);
const suppliers = []; for (let i = 0; i < 5; i++) suppliers.push(await person(`supplier ${i + 1}`, 12 + i, i === 0 ? PHONE : i === 1 ? SMALL : DESK));
const stranger = await person("stranger", 18, PHONE), S = suppliers;
const NAMES = [["GLN: 4012345-000009", "port:NLRTM"], ["port:SGSIN"], ["gln:4012345000009"], ["cloud:aws/us-east-1"], ["gln:4012345000009"]];

// ---- connecting and opening a pool
await lender.page.goto(HOME); await look(lender, "start-without-wallet-connected");
lender.refuse = 1; assert.match(await press(lender, "connect"), /You said no in the wallet/);
assert.equal(lender.sent.length, 0);
await press(lender, "connect"); assert.equal(lender.chain, 31337, "the wallet was moved to the pool's network, which it did not know");
await fill(lender, "verifier", verifier.address.slice(0, -1)); await fill(lender, "cap", "200,000"); assert.match(await press(lender, "open"), /Check the verifier's address/);
await fill(lender, "verifier", lender.address); assert.match(await press(lender, "open"), /cannot verify your own pool/);
await fill(lender, "verifier", verifier.address); await fill(lender, "cap", "lots"); assert.match(await press(lender, "open"), /Check the limit/);
await fill(lender, "cap", "200,000"); await look(lender, "open-a-pool");
lender.refuse = 2; assert.match(await press(lender, "open"), /said no/); // the test money is created, the pool is not
assert.match(await press(lender, "open"), /Your pool is open/); await sees(lender, "Propose at least 5 suppliers");
const POOL = /pool=(0x\w{40})/.exec(lender.page.url())[1], LINK = `${HOME}#pool=${POOL}`;
const read = (functionName, args = []) => pub.readContract({ address: POOL, abi, functionName, args });
ok("a wallet that says no costs nothing; a pool opens after bad input is corrected");

// ---- the group
await fill(lender, "supplier", "0x123"); assert.match(await press(lender, "propose"), /Check the supplier's address/);
await fill(lender, "supplier", verifier.address); assert.match(await press(lender, "propose"), /must be different wallets/);
for (const s of S) { await fill(lender, "supplier", s.address); assert.match(await press(lender, "propose"), /is proposed/); }
await fill(lender, "supplier", stranger.address); await press(lender, "propose"); assert.match(await press(lender, "withdrawNomination", stranger.address), /taken back/);
await look(lender, "lender-proposed");
await lender.page.locator('[data-do="copy"]', { hasText: "verifier's link" }).click(); const forVerifier = await lender.page.evaluate(() => navigator.clipboard.readText());
await connect(S[0], LINK); await sees(S[0], "The lender has proposed you");
await connect(stranger, LINK); await sees(stranger, "You have no part in this pool yet"); await look(stranger, "stranger");
await connect(verifier, forVerifier); await sees(verifier, "5 suppliers are waiting for you"); await look(verifier, "verifier-let-in");
await fill(verifier, "admit", stranger.address); assert.match(await press(verifier, "admit", ""), /has not proposed this supplier/);
for (const s of S) assert.match(await press(verifier, "admit", s.address), /is a member/);
const codes = [];
for (const s of S) { await press(verifier, "code", s.address); codes.push(await verifier.page.locator(`li[data-key="${s.address}"] .code`).innerText()); }
await look(verifier, "verifier-codes");
await verifier.page.reload(); await sees(verifier, "You are the verifier"); assert.equal(await verifier.page.locator(`li[data-key="${S[4].address}"] .code`).innerText(), codes[4], "a code is still there after a reload");
ok("the lender proposes, the verifier lets in and makes codes; neither can do the other's part");

// ---- sealed lists
async function fillList(s, i, names = NAMES[i], amount = "100,000") {
  for (const [k, n] of names.entries()) await fill(s, `name-${k}`, n);
  await fill(s, "amount", amount); await fill(s, "code", codes[i]);
  await s.page.check('[data-f="agree"]');
}
await sees(S[0], "Seal the list"); await fillList(S[0], 0);
await fill(S[0], "code", codes[1]); await sees(S[0], "another supplier or another pool"); assert.match(await press(S[0], "seal"), /Check the private code/);
await fill(S[0], "code", codes[0]); await fill(S[0], "name-1", "port:QQQQQ"); await look(S[0], "supplier-bad-name"); assert.match(await press(S[0], "seal"), /Check the names/);
await fill(S[0], "name-1", "port:NLRTM"); await fill(S[0], "amount", "100,000.01"); assert.match(await press(S[0], "seal"), /too much for this pool/);
await fill(S[0], "amount", "100,000"); await S[0].page.uncheck('[data-f="agree"]'); assert.match(await press(S[0], "seal"), /Look at the group first/);
await S[0].page.check('[data-f="agree"]'); await look(S[0], "supplier-list"); assert.equal(S[0].sent.length, 0);
S[0].refuse = 2; assert.match(await press(S[0], "seal"), /said no/); // sealed, but not opened to the verifier
await S[0].page.reload(); await sees(S[0], "One more step"); assert.match(await press(S[0], "openList"), /can check your list now/);
assert.deepEqual(S[0].sent, ["submit", "openToVerifier"]);
for (let i = 1; i < 5; i++) { await connect(S[i], LINK); await fillList(S[i], i, i === 4 ? ["gln:4012345000009", "port:DEHAM"] : NAMES[i]); if (i === 1) await look(S[i], "supplier-list-small"); assert.match(await press(S[i], "seal"), /Your list is sealed/); }
for (const s of S) assert.equal(await s.page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]).match(/4012345|NLRTM|us-east|fl2-/i)), null, "a supplier's browser keeps no names and no code");
ok("suppliers seal; bad names, codes and amounts are stopped before anything is sent; a half-finished sending can be finished");

// ---- comparing with documents. Supplier 5 has named a port that its documents do not mention.
await sees(verifier, "What do its documents say?");
const paper = async (i) => { for (const [k, n] of NAMES[i].entries()) await fill(verifier, `paper-${S[i].address}-${k}`, n); return press(verifier, "compare", S[i].address); };
verifier.refuse = 1; assert.match(await paper(0), /said no/);
await look(verifier, "verifier-compare");
for (let i = 0; i < 4; i++) { assert.match(await press(verifier, "compare", S[i].address).then((t) => (i ? paper(i) : t)), /matches the documents|does not match/); await verifier.page.locator(`[data-do="attest"][data-arg="${S[i].address}"]`).waitFor(); if (!i) { await fill(verifier, `paper-${S[0].address}-2`, "port:SGSIN"); assert.equal(await verifier.page.locator(`[data-do="attest"][data-arg="${S[0].address}"]`).count(), 0, "a change after the comparison takes the approval away"); assert.match(await press(verifier, "compare", S[0].address), /does not match/); await fill(verifier, `paper-${S[0].address}-2`, ""); await press(verifier, "compare", S[0].address); } assert.match(await press(verifier, "attest", S[i].address), /is approved/); }
const wrong = await paper(4); assert.match(wrong, /does not match/); assert.match(wrong, /holds 1 entry that you did not name/); assert.equal(await verifier.page.locator(`[data-do="attest"][data-arg="${S[4].address}"]`).count(), 0);
await look(verifier, "verifier-mismatch");
assert.match(await press(verifier, "remove", S[4].address), /no longer a member/);
await fill(lender, "supplier", S[4].address); assert.match(await press(lender, "propose"), /is proposed/);
await fill(verifier, "admit", S[4].address); await press(verifier, "admit", "");
await sees(S[4], "Seal the list"); await fillList(S[4], 4); await press(S[4], "seal");
await verifier.page.locator(`[data-do="compare"][data-arg="${S[4].address}"]`).waitFor(); assert.match(await paper(4), /matches/); await press(verifier, "attest", S[4].address);
ok("a list that says more than the documents cannot be approved; the supplier is let in again and sends a true one");

// ---- assessing. The group is back at the same list, so earlier agreements count again.
assert.equal(await read("assessed"), 0n); await sees(lender, "The group can be assessed"); await look(lender, "lender-assess");
lender.refuse = 4; assert.match(await press(lender, "assess"), /said no/); await sees(lender, "Assess, 6 steps");
assert.match(await press(lender, "assess"), /Everybody has been assessed/); assert.equal(await read("assessed"), 5n);
assert.equal(lender.sent.filter((x) => x === "assessNext").length, 9);
const figures = (v, card) => v.page.locator(`[data-key="${card}"] .nums dd`).allInnerTexts();
for (const [i, s] of S.entries()) {
  await sees(s, "Your offer is ready"); await press(s, "readOffer"); const [advance] = await figures(s, "offer");
  assert.equal(advance, i === 4 ? "$0" : "$100,000");
}
await sees(S[4], "This pool cannot offer you an advance"); await look(S[4], "supplier-refused");
ok("five offers, each read by its own supplier: the third behind the same factory gets nothing");

// ---- the lender's figures and money
await lender.page.selectOption('[data-f="who"]', "2"); let hit = 0;
for (let box = 0; box < 3 && !hit; box++) { await lender.page.selectOption('[data-f="box"]', String(box)); hit += /3 of 5 suppliers would stop, with \$200,000/.test(await press(lender, "drill")); }
assert.match(await press(lender, "report"), /report is ready/); await sees(lender, "$400,000"); await look(lender, "lender-figures");
await lender.page.reload(); await sees(lender, "sealed"); await press(lender, "readLender"); await sees(lender, "$400,000");
await fill(lender, "fund", "400,000"); assert.match(await press(lender, "fund"), /balance is too low/);
await press(lender, "mint"); assert.match(await toast(lender), /\$1,000,000/);
// The page is reloaded while a payment is under way: it must find the payment and not make a second one.
await fill(lender, "fund", "300,000"); lender.hush = "fund"; const before = lender.sent.length;
await lender.page.locator('[data-do="fund"]').click(); for (let n = 0; !lender.mute; n++) { assert.ok(n < 400, "the payment was never sent"); await lender.page.waitForTimeout(50); }
await lender.page.waitForTimeout(400); await lender.page.reload(); await lender.page.waitForFunction(() => /Looking for your last transaction/.test(document.body.innerText)); lender.mute = false; lender.hush = "";
await idle(lender); await sees(lender, "Set the advances aside"); assert.equal(lender.sent.slice(before).filter((x) => x === "fund").length, 1);
await press(lender, "purse"); await sees(lender, "$700,000");
await press(lender, "settle"); await sees(S[1], "Collect"); assert.match(await press(S[1], "claim"), /Nothing was set aside for you yet/); // 300,000 is too little for 400,000
await fill(lender, "fund", "150,000"); assert.match(await press(lender, "fund"), /\$150,000 is in the pool/); await press(lender, "settle");
for (const [i, s] of S.entries()) assert.match(await press(s, "claim"), i === 4 ? /Nothing was set aside/ : /You have collected \$100,000/);
await look(S[0], "supplier-collected"); await sees(S[0], "You have $100,000 to repay");
assert.deepEqual(await S[0].page.locator('[data-key="offer"] dd').allInnerTexts().then((x) => x.slice(0, 4)), ["$100,000", "$0", "$0", "$100,000"]);
await fill(lender, "withdraw", "60,000"); assert.match(await press(lender, "withdraw"), /Nothing was sent/);
await fill(lender, "withdraw", "50,000"); assert.match(await press(lender, "withdraw"), /\$50,000 is back/);
await fill(S[0], "repay", "100,001"); assert.match(await press(S[0], "repay"), /more than you have to repay/);
for (const s of S.slice(0, 3)) { await fill(s, "repay", "$40,000"); assert.match(await press(s, "repay"), /\$60,000 is left/); }
await sees(lender, "3 suppliers in this batch"); await press(lender, "release"); await fill(lender, "withdraw", "120,000"); assert.match(await press(lender, "withdraw"), /\$120,000 is back/);
await look(lender, "lender-end"); await look(S[1], "supplier-small-end");
ok("drill, report, money in, too little, enough, collected, repaid, released and taken out; a reload never pays twice");

// ---- another account, a lookalike, no wallet
S[0].account = stranger.account; const old = S[0].address; S[0].address = stranger.address; await S[0].page.evaluate((a) => window.walletSays("accountsChanged", [a]), stranger.address);
await sees(S[0], "You have no part in this pool yet"); assert.doesNotMatch(await S[0].page.locator("main").innerText(), /\$60,000|\$40,000/); void old;
await stranger.page.goto(`${HOME}#pool=${await read("token")}`); await stranger.page.reload(); await sees(stranger, "not this version of Faultline");
await stranger.page.goto(`${HOME}#pool=${"0x" + "12".repeat(20)}`); await sees(stranger, "There is no pool at this address");
const bare = await (await browser.newContext(PHONE)).newPage(); await bare.goto(LINK); await bare.waitForFunction(() => /There is no wallet in this browser/.test(document.body.innerText)); await bare.waitForFunction(() => /has collected/.test(document.body.innerText)); await look({ page: bare, name: "no wallet" }, "no-wallet");
ok("changing the account clears the page; other contracts are refused; without a wallet the public part shows");

console.log(`${everyone.reduce((n, v) => n + v.sent.length, 0)} transactions; ${S[2].asked.length} questions to one supplier's wallet: ${S[2].asked.join(", ")}`);
await browser.close();
assert.deepEqual([...new Set(problems)], []);
console.log("The pool app works from start to finish.");
