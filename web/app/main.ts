// The pool app: one page that shows a lender, a supplier or a verifier what is theirs to do, with their own wallet.
import "@fontsource/spline-sans-mono/400.css";
import "../style.css";
import "./app.css";
import mark from "../../landing/mark.svg?raw";
import { BaseError, ContractFunctionRevertedError, formatEther, getAddress, isAddress, type Hex } from "viem";
import { SLOTS, canonicalize, checkSlots, evidenceHash, newSalt, readCode, rosterHashOf, slotsFor, writeCode } from "../../lib/ids.js";
import { patch } from "../patch";
import * as P from "./pool";
import { accountOf, declined, useChain, wallets, type Found } from "./wallet";

const app = document.querySelector("#app")!;
const MIN = 5, MAX = 8, ONE = 1_000_000n;
const REPAY_BATCH = 3, COLLECT_WINDOW = 90 * 86400;

// ---- what the page knows
let me: P.Me | undefined, pool: P.State | undefined, at: Hex | undefined;
let asked: Hex[] = []; // suppliers the lender has proposed, from its own notes or from its link
let waiting = new Set<Hex>(); // those the contract still has as proposed
let invited = false, gas: bigint | undefined, loading = false, lost = "";
let busy = "", stage = "", note: { title: string; text?: string; bad?: boolean } | undefined;
const form: Record<string, string> = {};
const known = new Map<string, bigint | boolean>(); // decrypted values, by handle. In memory only
const checked = new Map<string, string[]>(); // supplier -> the names that matched, ready to be approved
const failed = new Map<string, string>(); // supplier -> why its list did not match
let purse: bigint | undefined;
let stay = false; // the page itself moves to another pool, and what it says is about that one
const found = wallets(() => { void resume(); render(); });

// ---- notes in this browser
const load = <T>(key: string, empty: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? "") ?? empty; } catch { return empty; } };
const save = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
const codesKey = () => `faultline-codes-${at}-${me!.address}`, askedKey = () => `faultline-asked-${at}`;
let codes: Record<string, Hex> = {}; // the verifier's salts

// ---- words
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const usd = (n: bigint) => `$${(n / ONE).toLocaleString("en-US")}${n % ONE ? `.${String(n % ONE).padStart(6, "0").replace(/0+$/, "").padEnd(2, "0")}` : ""}`;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "$100,000.50" in millionths of a dollar, or undefined. */
function dollars(text = "") {
  const m = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,6}))?$/.exec(text.trim());
  if (!m) return;
  const n = BigInt(m[1].replace(/,/g, "")) * ONE + BigInt((m[2] ?? "").padEnd(6, "0"));
  return n > 0n && n <= 1n << 52n ? n : undefined;
}
const address = (text = ""): Hex | undefined => (isAddress(text.trim(), { strict: true }) ? getAddress(text.trim()) : undefined);

const REASONS: Record<string, string> = {
  NotLender: "Only the lender of this pool can do this.", NotVerifier: "Only the verifier of this pool can do this.", NotMember: "This wallet is not a member of this pool.",
  LenderCannotVerify: "The lender, the verifier and the suppliers must be different wallets.", NotNominated: "The lender has not proposed this supplier, or has taken it back.", AlreadyMember: "This supplier is already a member.",
  RosterFull: `The pool is full. It takes ${MAX} suppliers.`, StaleRoster: "The group has just changed. Look at the new list, then try again.", AlreadySubmitted: "This wallet has already sent its list. It cannot be sent twice.",
  AlreadyAssessed: "This supplier has already been assessed.", CohortTooSmall: `The pool needs at least ${MIN} suppliers first.`, CohortIncomplete: "A supplier has not sent its list, or has not agreed to the present group.",
  EvidenceMissing: "The verifier has not approved every supplier yet.", NothingToAssess: "Every supplier has been assessed.", AssessmentPending: "Not every supplier has been assessed yet.", DrillBudgetSpent: "This pool has no drills left.",
  AlreadyReported: "There is already a report about this group.", NotClaimed: "Nothing has been collected yet, so there is nothing to repay.", BatchTooSmall: "Too few suppliers have repaid so far.", TooEarly: "It is too early for this.",
};
class Stop extends Error { constructor(readonly title: string, text = "") { super(text); } }
function explain(e: any): { title: string; text: string } {
  if (e instanceof Stop) return { title: e.title, text: e.message };
  if (declined(e)) return { title: "You said no in the wallet.", text: "Nothing was sent. You can try again whenever you like." };
  const refused = e instanceof BaseError && (e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null);
  const reason = refused && REASONS[refused.data?.errorName ?? ""];
  if (reason) return { title: "The pool did not accept this.", text: reason };
  const all = `${e?.message} ${e?.details ?? ""}`;
  if (e?.code === -32002 || /already pending/i.test(all)) return { title: "Your wallet is already asking you something.", text: "Open it and answer there first." };
  if (/insufficient funds|exceeds the balance/i.test(all)) return { title: "This wallet needs a little test BNB.", text: "It pays the network fee. The link at the bottom of the page gives you some for free." };
  if (/timed out|timeout|failed to fetch|http request failed|could not be found/i.test(all)) return { title: "The network did not answer in time.", text: "Wait a moment and try again. If something was sent, this page will find it first." };
  return { title: "That did not go through.", text: String(e?.shortMessage ?? e?.message ?? e).slice(0, 220) };
}

// ---- doing things, one at a time
const step = (text: string) => { busy = text; render(); };
P.hooks.stage = (s) => { stage = s; render(); };
async function run(first: string, f: () => Promise<string | void>) {
  if (busy) return;
  busy = first; note = undefined; render();
  try { const said = await f(); note = said ? { title: said } : undefined; } catch (e) { console.warn(e); note = { bad: true, ...explain(e) }; }
  stage = "";
  await refresh().then(details).catch(() => {}); // before the buttons come back, so that none of them shows what was true before
  busy = ""; render();
}
const write = (fn: string, args: unknown[] = []) => P.write(me!, at!, fn, args);

let turn = 0;
async function refresh() {
  if (!at) return;
  const n = ++turn, who = me?.address, where = at;
  const next = await P.look(where);
  const mine = !!who && !next.members.some((m) => m.address === who) && (await P.nominated(where, who));
  const seats = new Set(next.members.map((m) => m.address)), open = asked.filter((a) => !seats.has(a));
  const still = await Promise.all(open.map((a) => P.nominated(where, a)));
  const coins = who && (await P.pub.getBalance({ address: who }));
  if (n !== turn || where !== at || who !== me?.address) return; // something newer has been asked since
  pool = next; invited = mine; gas = coins; waiting = new Set(open.filter((_, i) => still[i])); lost = "";
}
async function go() {
  const [a, more] = [/pool=(0x[0-9a-fA-F]{40})/.exec(location.hash)?.[1], /ask=([0-9a-fA-Fx,]+)/.exec(location.hash)?.[1]];
  const next = a ? getAddress(a) : undefined;
  if (next !== at) { pool = undefined; known.clear(); checked.clear(); failed.clear(); purse = undefined; offer = undefined; tests = []; drills = []; reports = []; for (const k in form) delete form[k]; }
  at = next; lost = ""; turn++;
  if (!at) return render();
  loading = true; render();
  const where = at;
  try {
    const wrong = await P.doubt(where);
    if (where !== at) return;
    if (wrong) lost = wrong;
    else {
      asked = [...new Set([...load<Hex[]>(askedKey(), []), ...(more ?? "").split(",").filter((x) => isAddress(x, { strict: false })).map((x) => getAddress(x))])].slice(0, 40);
      recall(); await refresh(); await details();
    }
  } catch (e) { if (where === at) lost = "The network did not answer. Check your connection, then reload the page."; console.warn(e); }
  loading = false; render();
}
const recall = () => { codes = at && me ? load(codesKey(), {}) : {}; };

// ---- the wallet
const LAST = "faultline-wallet";
function sit(w: Found, a: Hex | undefined) {
  if (a === me?.address && w === me?.wallet) return;
  me = a && { wallet: w, address: a };
  known.clear(); checked.clear(); failed.clear(); purse = undefined; gas = undefined; invited = false; offer = undefined; tests = []; drills = []; reports = []; for (const k in form) delete form[k]; // nothing of one account may show for the next
  recall(); render(); void refresh().then(details).then(render, () => {});
}
const heard = new Set<Found>();
function listen(w: Found) {
  if (heard.has(w)) return;
  heard.add(w);
  w.provider.on?.("accountsChanged", (list: string[]) => { if (me?.wallet === w) sit(w, list[0] ? getAddress(list[0]) : undefined); });
}
async function connect(w: Found) {
  await run("Connecting", async () => {
    stage = "wallet"; render();
    const a = await accountOf(w, true);
    if (!a) throw new Stop("The wallet shared no account.", "Choose one in the wallet, then try again.");
    await useChain(w, P.chain);
    listen(w); sit(w, a);
    try { localStorage.setItem(LAST, w.id); } catch { /* it will just have to be asked again */ }
  });
}
/** After a reload: the same wallet again, if it still allows this page. Asks nobody. */
async function resume() {
  let id: string | null = null; try { id = localStorage.getItem(LAST); } catch { /* storage is off */ }
  const w = !me && found.find((x) => x.id === id);
  if (!w) return;
  const a = await accountOf(w, false).catch(() => undefined);
  if (a && !me) { listen(w); sit(w, a); }
}

// ---- values only this wallet can read
const zero = (h: string) => BigInt(h) === 0n;
async function reveal(handles: Hex[]) {
  const need = handles.filter((h) => !zero(h) && !known.has(h));
  if (need.length) (await P.decrypt(me!, pool!, need)).forEach((v, i) => known.set(need[i], v));
}
const val = (h: Hex) => (zero(h) ? 0n : known.get(h));
type Fig = { label: string; h: Hex; show?: (v: any) => string };
let offer: Fig[] | undefined, tests: { id: number; fig: Fig }[] = [], drills: { members: number; collapsed: Hex; loss: Hex }[] = [], reports: { members: number; lent: Hex; peakLoss: Hex; peakCount: Hex }[] = [];
const figure = ({ label, h, show = usd }: Fig) => { const v = val(h); return `<div><dt>${label}</dt><dd${v === undefined ? ' class="hidden"' : ""}>${v === undefined ? "sealed" : show(v)}</dd></div>`; };

const names = (prefix: string) => {
  const out: string[] = [];
  for (let i = 0; i < SLOTS; i++) { const t = (form[`${prefix}${i}`] ?? "").trim(); if (t) out.push(canonicalize(t)); } // throws on a bad name
  return [...new Set(out)].sort();
};
const nameNote = (text = "") => { if (!text.trim()) return { bad: false, text: "" }; try { return { bad: false, text: `Reads as ${canonicalize(text)}` }; } catch (e: any) { return { bad: true, text: e.message }; } };
/** The group as this page works it out itself. If it differs from the contract's hash, nobody should agree. */
function group() {
  const h = rosterHashOf({ chainId: P.chain.id, pool: at!, members: pool!.members.map((m) => m.address) });
  if (h !== pool!.rosterHash) throw new Stop("The list on this page does not match the pool.", "Reload the page before you agree to anything.");
  return h;
}

const DO: Record<string, (arg: string) => unknown> = {
  connect: (id) => connect(found.find((w) => w.id === id)!),
  leave: () => { try { localStorage.removeItem(LAST); } catch { /* nothing to forget */ } if (me) sit(me.wallet, undefined); note = undefined; render(); },
  copy: async (text) => { try { await navigator.clipboard.writeText(text); note = { title: "Copied." }; } catch { note = { bad: true, title: "Copying is blocked here.", text: "Select the text and copy it by hand." }; } render(); },
  visit: () => { const a = address(form.pool); if (!a) { note = { bad: true, title: "That is not a pool address.", text: "It starts with 0x and has 42 characters." }; return render(); } note = undefined; location.hash = `pool=${a}`; },
  again: () => go(),
  shut: () => { note = undefined; render(); },
  // lender
  open: () => run("Opening the pool", async () => {
    const verifier = address(form.verifier), cap = dollars(form.cap);
    if (!verifier) throw new Stop("Check the verifier's address.", "It starts with 0x and has 42 characters.");
    if (verifier === me!.address) throw new Stop("You cannot verify your own pool.", "The verifier must be somebody independent, with another wallet.");
    if (!cap) throw new Stop("Check the limit.", "Write an amount in dollars, such as 200,000.");
    const made = await P.openPool(me!, verifier, cap, BigInt(form.drills || "3"), step);
    stay = true; location.hash = `pool=${made}`;
    return "Your pool is open. Now propose the suppliers.";
  }),
  propose: () => run("Proposing the supplier", async () => {
    const a = address(form.supplier);
    if (!a) throw new Stop("Check the supplier's address.", "It starts with 0x and has 42 characters.");
    await refresh(); // somebody may have been removed a moment ago
    if (pool!.members.some((m) => m.address === a) || waiting.has(a)) throw new Stop("This supplier is already on the list.");
    await write("nominate", [a]);
    asked = [...new Set([...asked, a])]; save(askedKey(), asked); form.supplier = "";
    return `${short(a)} is proposed. The verifier can let it in now.`;
  }),
  withdrawNomination: (a) => run("Taking the proposal back", async () => { await write("withdrawNomination", [a]); asked = asked.filter((x) => x !== a); save(askedKey(), asked); return "The proposal is taken back."; }),
  remove: (a) => run("Removing the supplier", async () => { await write("remove", [a]); checked.delete(a); failed.delete(a); return `${short(a)} is no longer a member. Everybody else has to agree to the new group.`; }),
  assess: () => run("Checking the group", async () => {
    for (;;) {
      const left = stepsLeft();
      if (!left) return "Everybody has been assessed. Each supplier can read its own offer now.";
      step(`Checking the group: ${left} ${left === 1 ? "step" : "steps"} to go`);
      await write("assessNext"); await refresh();
    }
  }),
  drill: () => run("Sealing your choice", async () => {
    const [who, box] = [Number(form.who || 0), Number(form.box || 0)];
    const sealed = await P.encrypt(me!, at!, [{ type: "euint8", value: BigInt(who * SLOTS + box) }]);
    step("Running the drill"); await write("drill", [sealed.encryptedValues[0], sealed.inputProof]);
    await refresh(); await details(); step("Reading the result");
    const d = drills.at(-1)!; await reveal([d.collapsed, d.loss]);
    const n = Number(val(d.collapsed));
    return n ? `${n} of ${d.members} suppliers would stop, with ${usd(val(d.loss) as bigint)} behind them.` : "No result. Fewer than three suppliers depend on that box, so the pool says nothing about them.";
  }),
  report: () => run("Writing the report", async () => { await write("report"); await refresh(); await details(); step("Reading the report"); const r = reports.at(-1)!; await reveal([r.lent, r.peakLoss, r.peakCount]); return "The report is ready."; }),
  readLender: () => run("Reading your figures", async () => { await reveal([...drills.flatMap((d) => [d.collapsed, d.loss]), ...reports.flatMap((r) => [r.lent, r.peakLoss, r.peakCount])]); }),
  purse: () => run("Reading your balance", async () => { purse = await P.balance(me!, pool!); }),
  mint: () => run("Getting test money", async () => { const n = me!.address === pool!.lender ? 1_000_000n : 100_000n; await P.testMoney(me!, pool!, n * ONE, (i, of) => step(`Getting test money, ${i} of ${of}`)); step("Reading your balance"); purse = await P.balance(me!, pool!); return `You have ${usd(purse)} in test dollars.`; }),
  fund: () => run("Reading your balance", async () => {
    const n = await pay(form.fund); step("Paying in"); await write("fund", n); form.fund = ""; step("Reading your balance");
    const before = purse!; purse = await P.balance(me!, pool!);
    return `${usd(before - purse)} is in the pool. Set the advances aside next.`;
  }),
  settle: () => run("Setting the advances aside", async () => { await write("settle"); return "Done. If the pool held enough for every offer, each supplier can collect now. If not, nothing moved: pay in more and do this again."; }),
  withdraw: () => run("Reading your balance", async () => {
    const n = dollars(form.withdraw); if (!n) throw new Stop("Check the amount.", "Write an amount in dollars, such as 10,000.");
    const before = await P.balance(me!, pool!), x = await sealed(n); step("Taking money out"); await write("withdraw", x); step("Reading your balance");
    purse = await P.balance(me!, pool!); form.withdraw = "";
    if (purse === before) throw new Stop("Nothing was sent.", "Less than that is free in the pool. Money set aside for suppliers stays there.");
    return `${usd(purse - before)} is back in your wallet.`;
  }),
  release: () => run("Releasing the repayments", async () => { await write("releaseRepayments"); return "The repayments are free in the pool now. Drills have ended for this pool."; }),
  lapse: (a) => run("Taking back what was not collected", async () => { await write("lapse", [a]); return `The money set aside for ${short(a)} joins the next batch of repayments.`; }),
  // verifier
  admit: (a) => run("Letting the supplier in", async () => {
    const who = a ? getAddress(a) : address(form.admit);
    if (!who) throw new Stop("Check the supplier's address.", "It starts with 0x and has 42 characters.");
    await write("admit", [who]); form.admit = ""; return `${short(who)} is a member. Give it its private code next.`;
  }),
  code: (a) => { recall(); if (codes[a]) return render(); codes = { ...codes, [a]: newSalt() }; if (!save(codesKey(), codes)) note = { bad: true, title: "This browser keeps no notes.", text: "Copy the code to a safe place now. You need it again to check the list." }; render(); },
  oldCode: (a) => { try { codes = { ...codes, [a]: readCode(form[`old-${a}`] ?? "", { pool: at!, supplier: a }) as Hex }; save(codesKey(), codes); note = { title: "The code fits this supplier." }; } catch (e: any) { note = { bad: true, title: "This code does not fit.", text: `${e.message}.` }; } render(); },
  compare: (a) => run("Reading the sealed list", async () => {
    let paper: string[]; try { paper = names(`paper-${a}-`); } catch (e: any) { throw new Stop("Check the names.", `${e.message}.`); }
    checked.delete(a); failed.delete(a);
    const seen = (await P.decrypt(me!, pool!, (await P.view(at!, "idHandles", [a])) as Hex[])) as bigint[];
    const { ok, missing, unexplained } = checkSlots(seen, paper, { pool: at!, supplier: a, salt: codes[a] });
    if (ok) { checked.set(a, paper); return "The list matches the documents. You can approve it."; }
    const why = [missing.length && `The documents name ${missing.join(" and ")}, but the list does not.`, unexplained > missing.length && `The list holds ${count(unexplained - missing.length, "entry", "entries")} that you did not name.`, unexplained && unexplained <= missing.length && "The list holds something else in that place."].filter(Boolean).join(" ");
    failed.set(a, why); throw new Stop("The list does not match. Do not approve it.", `${why} Check your typing and the private code first.`);
  }),
  attest: (a) => run("Approving the list", async () => { await write("attest", [a, evidenceHash({ chainId: P.chain.id, pool: at!, supplier: a as Hex, salt: codes[a], names: checked.get(a)! })]); checked.delete(a); for (const k in form) if (k.startsWith(`paper-${a}`)) delete form[k]; return `${short(a)} is approved.`; }),
  // supplier
  seal: () => run("Sealing your list", async () => {
    let list: string[]; try { list = names("name-"); } catch (e: any) { throw new Stop("Check the names.", `${e.message}.`); }
    if (!list.length) throw new Stop("Name at least one thing you depend on.");
    const amount = dollars(form.amount); if (!amount) throw new Stop("Check the amount.", "Write an amount in dollars, such as 100,000.");
    if (amount > pool!.cap / 2n) throw new Stop("That is too much for this pool.", `It offers at most ${usd(pool!.cap / 2n)} to one supplier. A higher request counts as zero.`);
    let salt: Hex; try { salt = readCode(form.code ?? "", { pool: at!, supplier: me!.address }) as Hex; } catch (e: any) { throw new Stop("Check the private code.", `${e.message}.`); }
    if (form.agree !== "yes") throw new Stop("Look at the group first.", "Tick the box if you agree to be assessed together with these suppliers.");
    const roster = group();
    const x = await P.encrypt(me!, at!, [...slotsFor(list, { pool: at!, supplier: me!.address, salt }), amount].map((value) => ({ type: "euint64" as const, value })));
    const [a, b, c, d, r] = x.encryptedValues;
    step("Sending your sealed list, 1 of 2"); await write("submit", [[a, b, c, d], r, x.inputProof, roster]);
    for (const k in form) delete form[k]; // the names have done their work
    step("Letting the verifier read it, 2 of 2"); await write("openToVerifier");
    return "Your list is sealed. Only you and the verifier can read it.";
  }),
  openList: () => run("Letting the verifier read your list", async () => { await write("openToVerifier"); return "The verifier can check your list now."; }),
  consent: () => run("Agreeing to the group", async () => { await write("consent", [group()]); return "You have agreed to the present group."; }),
  readOffer: () => run("Reading your offer", async () => { await details(); await reveal([...offer!.map((f) => f.h), ...tests.map((t) => t.fig.h)]); }),
  claim: () => run("Collecting", async () => {
    await write("claim"); step("Reading what you received"); await refresh(); await details(); await reveal(offer!.map((f) => f.h)); purse = undefined;
    const got = val(offer!.find((f) => f.label === "Collected, to repay")!.h) as bigint;
    return got ? `You have collected ${usd(got)}.` : "Nothing was set aside for you yet. From outside nobody can see that.";
  }),
  repay: () => run("Reading your balance", async () => { await details(); const owes = offer!.find((f) => f.label === "Collected, to repay")!; await reveal([owes.h]); const n = await pay(form.repay, val(owes.h) as bigint); step("Repaying"); await write("repay", n); form.repay = ""; purse = undefined; await refresh(); await details(); step("Reading what is left"); await reveal(offer!.map((f) => f.h)); return `Repaid. ${usd(val(offer!.find((f) => f.label === "Collected, to repay")!.h) as bigint)} is left to repay.`; }),
};
const sealed = async (n: bigint) => { const x = await P.encrypt(me!, at!, [{ type: "euint64", value: n }]); return [x.encryptedValues[0], x.inputProof]; };
/** Checks an amount against the wallet's own balance. The token would quietly send zero instead of too much. */
async function pay(text = "", most?: bigint) {
  const n = dollars(text); if (!n) throw new Stop("Check the amount.", "Write an amount in dollars, such as 10,000.");
  if (most !== undefined && n > most) throw new Stop("That is more than you have to repay.", `It is ${usd(most)}.`);
  purse = await P.balance(me!, pool!);
  if (n > purse) throw new Stop("Your balance is too low.", `You have ${usd(purse)} in test dollars.`);
  await P.letPay(me!, pool!, () => step("Letting the pool take the payment"));
  step("Sealing the amount"); return sealed(n);
}
/** Which sealed values there are to read. Handles change with every payment, so they are always asked again. */
async function details() {
  const p = pool, who = me?.address; if (!p || !who) return;
  const V = (f: string, a: unknown[] = []) => P.view(p.address, f, a);
  if (who === p.lender) {
    const [d, r] = await Promise.all([Promise.all(Array.from({ length: p.drillCount }, (_, i) => V("drillAt", [i]))), Promise.all(Array.from({ length: p.reportCount }, (_, i) => V("reportAt", [i])))]);
    if (who === me?.address && p.address === at) { drills = d as any; reports = r as any; }
  } else if (p.members.some((m) => m.address === who && m.assessed)) {
    const [advance, due, owed, drawn, ...hits] = (await Promise.all([...["advanceHandle", "dueHandle", "owedHandle", "drawnHandle"].map((f) => V(f, [who])), ...Array.from({ length: p.drillCount }, (_, i) => V("hitHandle", [i, who]))])) as Hex[];
    if (who !== me?.address || p.address !== at) return;
    offer = [{ label: "Open advance", h: advance }, { label: "Waiting for the lender's money", h: due }, { label: "Ready to collect", h: owed }, { label: "Collected, to repay", h: drawn }];
    tests = hits.map((h, i) => ({ id: i + 1, fig: { label: `Drill ${i + 1}`, h, show: (v) => (v ? "You would stop" : "You would go on, or too few would stop to say") } }));
  }
}
const stepsLeft = () => (pool!.assessed === pool!.members.length ? 0 : (pool!.members.length - pool!.assessed) * 2 - (pool!.assessed === 0 ? 1 : 0) - (pool!.nextSlot ? 1 : 0));

// ---- the page
const btn = (name: string, label: string, { arg = "", kind = "quiet", small = false } = {}) => `<button type="button" class="${kind}${small ? " small" : ""}" data-key="${esc(name + arg)}" data-do="${name}" data-arg="${esc(arg)}"${busy ? ' aria-disabled="true"' : ""}>${label}</button>`;
const field = (name: string, label: string, { hint = "", bad = false, wide = false, holder = "", mode = "" } = {}) => `<label class="field${wide ? " wide" : ""}${bad ? " bad" : ""}" data-key="${esc(name)}">${label}<input data-f="${esc(name)}" value="${esc(form[name] ?? "")}" placeholder="${esc(holder)}" autocomplete="off" autocapitalize="off" spellcheck="false"${mode ? ` inputmode="${mode}"` : ""}${bad ? ' aria-invalid="true"' : ""}><small>${esc(hint)}</small></label>`;
const choice = (name: string, label: string, options: [string, string][]) => `<label class="field" data-key="${name}">${label}<select data-f="${name}">${options.map(([v, t]) => `<option value="${v}"${(form[name] ?? options[0][0]) === v ? " selected" : ""}>${t}</option>`).join("")}</select><small></small></label>`;
const card = (key: string, title: string, body: string, next = false) => `<section class="card${next ? " next" : ""}" data-key="${key}"><h2>${title}</h2>${body}</section>`;
const person = (a: string) => `<code>${a}</code>${a === me?.address ? " (you)" : ""}`;
const nameFields = (prefix: string) => `<div class="fields">${Array.from({ length: SLOTS }, (_, i) => { const n = nameNote(form[`${prefix}${i}`]); return field(`${prefix}${i}`, `Dependency ${i + 1}${i ? " (if any)" : ""}`, { hint: n.text, bad: n.bad, holder: ["gln:4012345000009", "port:NLRTM", "cloud:aws/us-east-1", ""][i] }); }).join("")}</div><p>Use a company's LEI (<code>lei:</code>), a site's GLN (<code>gln:</code>), a port (<code>port:</code>) or a cloud region (<code>cloud:</code>).</p>`;
const link = (ask: Hex[] = []) => `${location.origin}${location.pathname}${location.search}#pool=${at}${ask.length ? `&ask=${ask.join(",")}` : ""}`;

function where(m: P.Member) {
  if (m.assessed) return m.claimed ? "<b>Assessed</b>, has collected" : "<b>Assessed</b>";
  if (!m.submitted) return "Has not sent its list yet";
  if (!m.opened) return "List sent, not opened to the verifier yet";
  if (!m.attested) return `Waiting for the verifier${m.consented ? "" : ". <em>Has to agree to the present group</em>"}`;
  return m.consented ? "<b>Approved</b>, ready to be assessed" : "Approved. <em>Has to agree to the present group</em>";
}
const members = (extra = (_: P.Member) => "") => `<ul class="people">${pool!.members.map((m) => `<li data-key="${m.address}">${person(m.address)}<span class="state">${where(m)}</span>${extra(m)}</li>`).join("")}</ul>`;
const ready = () => pool!.members.length >= MIN && pool!.members.every((m) => m.submitted && m.consented && m.attested);
const assessCard = (next: boolean) => card("assess", "Assess the group", `<p>The pool compares the sealed lists and works out each offer. Nobody sees a list, and anyone may run this. Your wallet asks once for each step.</p><div class="btns">${btn("assess", `Assess, ${count(stepsLeft(), "step")}`, { kind: next ? "go" : "quiet" })}</div>`, next);

function lender(): [string, string, string] {
  const p = pool!, all = p.members.length, done = all >= MIN && p.assessed === all, open = [...waiting];
  const need = Math.max(0, MIN - all - open.length);
  const lead = done ? (p.settledAt ? "The advances are set aside. Suppliers collect and repay from here." : p.drillCount || !p.drillsLeft ? "Pay in the money and set the advances aside." : "Every offer is ready. Run a drill before you pay in.")
    : ready() ? "Everybody is approved. The group can be assessed."
    : need ? `Propose ${need === MIN ? `at least ${MIN} suppliers` : `${count(need, "more supplier")}`}.`
    : all < MIN || open.length ? "Send the verifier its link, so that it can let your suppliers in." : "Your suppliers and the verifier are at work.";
  const people = card("people", "Suppliers", `<p>You propose a supplier and the verifier lets it in. The pool starts at ${MIN} and takes ${MAX}. Complete the group early: whenever it changes, everybody has to agree again.</p>
    ${all ? members((m) => (m.assessed ? (m.claimed || !p.settledAt || p.now < p.settledAt + COLLECT_WINDOW ? "" : `<div class="btns">${btn("lapse", "Take back what it did not collect", { arg: m.address, small: true })}</div>`) : `<div class="btns">${btn("remove", "Remove", { arg: m.address, small: true })}</div>`)) : ""}
    ${open.length ? `<h3>Proposed, not let in yet</h3><ul class="people">${open.map((a) => `<li data-key="${a}">${person(a)}<div class="btns">${btn("withdrawNomination", "Take back", { arg: a, small: true })}</div></li>`).join("")}</ul>` : ""}
    ${all < MAX ? `<div class="fields">${field("supplier", "Supplier's wallet address", { holder: "0x…", wide: true })}</div>` : ""}
    <div class="btns">${all < MAX ? btn("propose", "Propose this supplier", { kind: need ? "go" : "quiet" }) : ""}${open.length ? btn("copy", "Copy the verifier's link", { arg: link(open), kind: need ? "quiet" : "go" }) : ""}${all || open.length ? btn("copy", "Copy the suppliers' link", { arg: link() }) : ""}</div>`, !done && !ready());
  const sealedFigures = [...drills.flatMap((d) => [d.collapsed, d.loss]), ...reports.flatMap((r) => [r.lent, r.peakLoss, r.peakCount])].some((h) => val(h) === undefined);
  const risk = !done ? "" : card("risk", "Look for a hidden weak point", `<p>Pick a supplier and one of its ${SLOTS} sealed boxes, and pretend that what is inside breaks. You learn how many would stop, never who or what. ${p.drillsLeft ? `This pool has <b>${count(p.drillsLeft, "drill")}</b> left.` : "This pool has <b>no drills left</b>."}</p>
    ${p.drillsLeft ? `<div class="fields">${choice("who", "Supplier", p.members.map((m, i) => [String(i), short(m.address)]))}${choice("box", "Sealed box", Array.from({ length: SLOTS }, (_, i) => [String(i), `Box ${i + 1}`]))}</div><div class="btns">${btn("drill", "Run the drill", { kind: p.drillCount || p.settledAt ? "quiet" : "go" })}</div>` : ""}
    ${drills.map((d, i) => `<h3>Drill ${i + 1}</h3><dl class="nums">${figure({ label: "Would stop", h: d.collapsed, show: (v) => (v ? `${v} of ${d.members}` : "Fewer than 3") })}${figure({ label: "Money behind them", h: d.loss })}</dl>`).join("")}
    ${reports.map((r, i) => `<h3>Report ${i + 1}, about ${r.members} suppliers</h3><dl class="nums">${figure({ label: "Lent in all", h: r.lent })}${figure({ label: "Most money ever behind one dependency", h: r.peakLoss })}${figure({ label: "Most suppliers behind one", h: r.peakCount, show: (v) => (v ? String(v) : "Fewer than 3") })}</dl>`).join("")}
    <div class="btns">${sealedFigures ? btn("readLender", "Read my figures") : ""}${p.reportedFor === p.rosterHash ? "" : btn("report", "Write a report on the group")}</div>`, !p.drillCount && !!p.drillsLeft && !p.settledAt);
  const can = p.repayers >= REPAY_BATCH || (p.releaseAfter > 0 && p.now >= p.releaseAfter);
  const money = !done ? "" : card("money", "Money", `<p>Pay in, then set the advances aside. The pool pays everybody or nobody, and it does not say which. The report shows how much is needed.</p>
    <dl class="nums"><div><dt>Your test dollars</dt><dd${purse === undefined ? ' class="hidden"' : ""}>${purse === undefined ? "sealed" : usd(purse)}</dd></div></dl>
    <div class="btns">${btn("purse", "Read my balance", { small: true })}${btn("mint", "Get $1,000,000 of test money", { small: true })}</div>
    <div class="fields">${field("fund", "Pay in", { holder: "500,000", mode: "decimal" })}${p.settledAt ? field("withdraw", "Take out what is free", { holder: "10,000", mode: "decimal" }) : ""}</div>
    <div class="btns">${btn("fund", "Pay in", { kind: p.settledAt ? "quiet" : "go" })}${btn("settle", "Set the advances aside")}${p.settledAt ? btn("withdraw", "Take out") : ""}</div>
    ${p.repayers || p.releaseAfter ? `<h3>Repayments</h3><p>${count(p.repayers, "supplier")} in this batch. It is released once there are ${REPAY_BATCH}, or 30 days after the last one joined, so that no single repayment shows. Releasing ends the drills.</p>${can ? `<div class="btns">${btn("release", "Release the repayments")}</div>` : ""}` : ""}`, !!p.drillCount && !p.settledAt);
  return ["You are the lender", lead, [people, ready() && !done ? assessCard(true) : "", risk, money].join("")];
}

function verifier(): [string, string, string] {
  const p = pool!, open = [...waiting], due = p.members.filter((m) => m.opened && !m.attested), need = p.members.filter((m) => !m.submitted && !codes[m.address]);
  const lead = open.length ? `${count(open.length, "supplier")} ${open.length === 1 ? "is" : "are"} waiting for you to let ${open.length === 1 ? "it" : "them"} in.` : need.length ? `Give ${count(need.length, "supplier")} a private code.` : due.length ? `${count(due.length, "list")} to compare with documents.` : p.members.length < MIN ? "Waiting for the lender to propose more suppliers." : p.members.every((m) => m.attested) ? "You have approved everybody." : "Waiting for the suppliers to send their lists.";
  const admit = p.members.length >= MAX ? "" : card("admit", "Let suppliers in", `<p>Only let in a business you have identified yourself, and check that the address is really theirs.</p>
    ${open.length ? `<ul class="people">${open.map((a) => `<li data-key="${a}">${person(a)}<div class="btns">${btn("admit", "Let in", { arg: a, kind: "go", small: true })}</div></li>`).join("")}</ul>` : ""}
    <div class="fields">${field("admit", "Another address the lender has proposed", { holder: "0x…", wide: true })}</div><div class="btns">${btn("admit", "Let this one in")}</div>`, open.length > 0);
  const list = card("lists", "Suppliers", p.members.length ? `<p>Give every supplier its own private code before it seals its list, in person or through a private message. Never put a code on a public page.</p>${members((m) => {
    if (m.assessed || m.attested) return "";
    const a = m.address, code = codes[a] && writeCode({ pool: at!, supplier: a, salt: codes[a] });
    const remove = btn("remove", "Remove", { arg: a, small: true });
    if (!code) return m.submitted
      ? `<p>The code you gave this supplier is not in this browser. Paste it from your own records. Never accept one from the supplier.</p><div class="fields">${field(`old-${a}`, "Private code", { holder: "fl2-…", wide: true })}</div><div class="btns">${btn("oldCode", "Use this code", { arg: a, small: true })}${remove}</div>`
      : `<div class="btns">${btn("code", "Make its private code", { arg: a, kind: "go", small: true })}${remove}</div>`;
    const show = `<code class="code">${code}</code><div class="btns">${btn("copy", "Copy the code", { arg: code, small: true })}`;
    if (!m.opened) return `<p>Send this to the supplier and keep a copy for yourself. This browser remembers it too.</p>${show}${remove}</div>`;
    const why = failed.get(a);
    return `<h3>What do its documents say?</h3><p>Type the names from the documents, not from what the supplier tells you.</p>${nameFields(`paper-${a}-`)}
      ${why ? `<p><strong>Does not match.</strong> ${esc(why)} If the documents are right, remove the supplier. The lender can propose it again, and it can send a new list.</p>` : ""}
      <div class="btns">${checked.has(a) ? btn("attest", "Approve", { arg: a, kind: "go" }) : btn("compare", "Compare with the sealed list", { arg: a, kind: "go" })}${remove}</div><details><summary>Its private code</summary>${show}</div></details>`;
  })}` : "<p>Nobody is a member yet.</p>", !open.length && (need.length > 0 || due.length > 0));
  return ["You are the verifier", lead, admit + list + (ready() && stepsLeft() ? assessCard(false) : "")];
}

function supplier(): [string, string, string] {
  const p = pool!, m = p.members.find((x) => x.address === me!.address);
  if (!m) return ["You are a supplier", "The lender has proposed you. The verifier has to let you in next.", card("wait", "What you need", `<p>The verifier will ask you for documents and then give you a private code. This page changes by itself when you are in.</p>`)];
  const limit = `Up to ${usd(p.cap / 2n)}`, all = p.members.length;
  const list = card("group", "The group", `<p>You are assessed together with these suppliers. The pool only ever says things about three of them or more.</p>${members()}`);
  if (!m.submitted) {
    const fit = (() => { if (!form.code?.trim()) return { bad: false, text: "The verifier gives you this. Do not share it." }; try { readCode(form.code, { pool: at!, supplier: me!.address }); return { bad: false, text: "This code is yours." }; } catch (e: any) { return { bad: true, text: `${e.message}.` }; } })();
    return ["You are a supplier", "Seal the list of what you depend on.", list + card("seal", "Your sealed list", `<p>Everything is encrypted in this browser before it leaves. The lender and the other suppliers never see it. You can send it only once.</p>
      ${nameFields("name-")}<div class="fields">${field("amount", "Advance you ask for", { hint: limit, holder: "100,000", mode: "decimal" })}${field("code", "Your private code", { hint: fit.text, bad: fit.bad, holder: "fl2-…", wide: true })}</div>
      <label class="tick" data-key="agree"><input type="checkbox" data-f="agree"${form.agree === "yes" ? " checked" : ""}><span>I agree to be assessed together with the ${count(all, "supplier")} listed above.${all < MIN ? ` The group is not complete yet. If you wait until it has at least ${MIN}, you agree only once.` : ""}</span></label>
      <div class="btns">${btn("seal", "Seal and send", { kind: "go" })}</div>`, true)];
  }
  if (!m.assessed) {
    const agree = m.consented ? "" : card("consent", "The group has changed", `<p>Look at the list below. Nothing goes on until everybody has agreed to it.</p><div class="btns">${btn("consent", "Agree to this group", { kind: "go" })}</div>`, true);
    const open = m.opened ? "" : card("open", "Let the verifier read your list", `<p>Your list is on the network, but the verifier cannot check it yet. This opens it to the verifier alone, for good.</p><div class="btns">${btn("openList", "Let the verifier read it", { kind: "go" })}</div>`, true);
    const lead = open ? "One more step: let the verifier read your list." : agree ? "The group has changed. Do you still agree?" : !m.attested ? "Your list is sealed. The verifier compares it with your documents." : ready() ? "Everybody is approved. The group can be assessed." : "You are approved. The others are not ready yet.";
    return ["You are a supplier", lead, open + agree + (ready() ? assessCard(true) : "") + list];
  }
  const shown = offer && offer.every((f) => val(f.h) !== undefined), advance = offer && (val(offer[0].h) as bigint | undefined), owed = offer && (val(offer[2].h) as bigint | undefined), drawn = offer && (val(offer[3].h) as bigint | undefined);
  const lead = !shown ? "Your offer is ready. Only you can read it." : owed ? `${usd(owed)} is ready for you to collect.` : drawn ? `You have ${usd(drawn)} to repay.` : advance ? `You are offered ${usd(advance)}. The lender has to pay in first.` : m.claimed && p.settledAt ? "Nothing is open for you here." : "This pool cannot offer you an advance.";
  const why = shown && !advance && !m.claimed ? "<p>Paying you would put too much money behind something you share with others, or you asked for too much. Nobody else can see this: from outside, all suppliers look the same.</p>" : "";
  const mine = card("offer", "Your offer", `${why}${offer ? `<dl class="nums">${offer.map(figure).join("")}</dl>` : ""}${tests.length ? `<h3>What the lender's drills say about you</h3><dl class="nums">${tests.map((t) => figure(t.fig)).join("")}</dl>` : ""}<div class="btns">${shown && tests.every((t) => val(t.fig.h) !== undefined) ? "" : btn("readOffer", shown ? "Read the drills" : "Read my offer", { kind: shown ? "quiet" : "go" })}</div>`, !shown);
  const collect = card("collect", "Collect", `<p>${p.settledAt ? "Collecting looks the same from outside whether or not something is waiting for you. If everybody collects, nobody stands out." : "The lender has not set any money aside yet."}</p>${p.settledAt ? `<div class="btns">${btn("claim", m.claimed ? "Collect again" : "Collect", { kind: m.claimed ? "quiet" : "go" })}</div>` : ""}`, !!shown && !!p.settledAt && !m.claimed);
  const back = m.claimed && p.settledAt ? card("repay", "Repay", `<p>The lender sees repayments only as a batch of ${REPAY_BATCH} or more suppliers.</p><dl class="nums"><div><dt>Your test dollars</dt><dd${purse === undefined ? ' class="hidden"' : ""}>${purse === undefined ? "sealed" : usd(purse)}</dd></div></dl><div class="fields">${field("repay", "Amount", { holder: "10,000", mode: "decimal" })}</div><div class="btns">${btn("repay", "Repay", { kind: drawn ? "go" : "quiet" })}${btn("purse", "Read my balance")}</div>`) : "";
  return ["You are a supplier", lead, mine + collect + back + list];
}

function body(): string {
  if (!at) {
    const start = !me ? "" : card("open", "Open a pool", `<p>You become its lender. Agree with an independent verifier first, such as an auditor. These settings can never be changed.</p>
      <div class="fields">${field("verifier", "Verifier's wallet address", { holder: "0x…", wide: true })}${field("cap", "Most money behind any one dependency", { holder: "200,000", mode: "decimal", hint: dollars(form.cap) ? `One supplier can get at most ${usd(dollars(form.cap)! / 2n)}` : "In dollars. One supplier can get half of it." })}${choice("drills", "Drills you may run", [["3", "3"], ["2", "2"], ["1", "1"], ["0", "None"]])}</div>
      <div class="btns">${btn("open", "Open the pool", { kind: "go" })}</div>`);
    return `<p class="lead">Open a pool as a lender, or join one.</p><p>A lender, a verifier and at least ${MIN} suppliers use this page, each with their own wallet. All money here is test money.</p>${me ? "" : door()}${card("visit", "Join a pool", `<p>Open the link you were sent, or enter the pool's address.</p><div class="fields">${field("pool", "Pool address", { holder: "0x…", wide: true })}</div><div class="btns">${btn("visit", "Go to this pool")}</div>`)}${start}`;
  }
  if (lost) return `<p class="lead">This pool cannot be used here.</p><p>${esc(lost)}</p><div class="btns">${btn("again", "Try again")}<a class="quiet" href="#">Start page</a></div>`;
  if (!pool) return `<p class="lead">${loading ? "Looking for the pool" : "Nothing to show yet."}</p>`;
  const p = pool, who = me?.address;
  const [role, lead, cards] = !who ? ["", "Connect your wallet to see your part.", door() + card("group", "The group", p.members.length ? members() : "<p>Nobody is a member yet.</p>")]
    : who === p.lender ? lender() : who === p.verifier ? verifier() : invited || p.members.some((m) => m.address === who) ? supplier()
    : ["You have no part in this pool yet", "Send your address to the lender.", card("ask", "Your address", `<p>If you are a supplier, the lender has to propose this address and the verifier has to let it in. If you expected something else here, choose the right account in your wallet.</p><code class="code">${who}</code><div class="btns">${btn("copy", "Copy my address", { arg: who, kind: "go" })}</div>`)];
  const facts = card("facts", "This pool", `<dl class="nums"><div><dt>Suppliers</dt><dd>${p.members.length} of ${MAX}</dd></div><div><dt>Most money behind any one dependency</dt><dd>${usd(p.cap)}</dd></div><div><dt>Drills left</dt><dd>${p.drillsLeft}</dd></div></dl>
    <details><summary>Addresses</summary><p>Pool<br><code>${at}</code></p><p>Lender<br><code>${p.lender}</code></p><p>Verifier<br><code>${p.verifier}</code></p><p>The code at the pool's address is the published Faultline contract.</p></details><div class="btns">${btn("copy", "Copy the pool's link", { arg: link(), small: true })}</div>`);
  return `${role ? `<p class="tag role">${role}</p>` : ""}<p class="lead" data-key="lead">${lead}</p>${cards}${facts}`;
}
const door = () => card("door", "Connect your wallet", found.length ? `<p>The page asks for your address. It cannot move anything unless you confirm it in the wallet.</p><div class="btns pick">${found.map((w) => btn("connect", `${w.icon ? `<img src="${esc(w.icon)}" alt="">` : ""}${esc(w.name)}`, { arg: w.id, kind: "go" })).join("")}</div>` : `<p>There is no wallet in this browser. On a computer, install a wallet extension such as MetaMask and reload the page. On a phone, open this page in the browser inside your wallet app.</p><p>No wallet? <a href="../">The demo</a> plays the whole story without one.</p>`, true);

let shown = "";
function render() {
  const said = busy ? `<b class="dots">${esc(busy)}</b>${stage === "wallet" ? "<p>Your wallet is asking you. Open it and confirm there.</p>" : stage === "network" ? "<p>Sent. The network usually needs a few seconds.</p>" : ""}` : note ? `<b>${esc(note.title)}</b>${note.text ? `<p>${esc(note.text)}</p>` : ""}` : "";
  const html = `<header><h1>${mark.replace(/<\?xml.*?\?>/, "")}<a href="#" style="text-decoration:none">Faultline</a></h1><div class="you">${me ? `<span title="${me.address}">${short(me.address)}</span>${btn("leave", "Disconnect", { small: true })}` : ""}</div><p class="net">${P.chain.name}. Test money only.</p></header>
    <main>${body()}</main>
    <div class="toast" data-key="toast"><div class="note${note?.bad && !busy ? " bad" : ""}"><div role="status">${said}</div>${said && !busy ? `<button type="button" class="shut" data-do="shut" aria-label="Close this message">×</button>` : ""}</div></div>
    <footer>${me && gas !== undefined && !P.isMock ? `<span>${Number(formatEther(gas)).toFixed(4)} test BNB for fees</span>` : ""}<a href="https://www.bnbchain.org/en/testnet-faucet" rel="noreferrer noopener" target="_blank">Free test BNB</a><a href="../">Demo without a wallet</a><a href="../../docs/">Documentation</a></footer>`;
  if (html === shown) return;
  shown = html; patch(app, html);
  for (const b of app.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) b.checked = form[b.dataset.f!] === "yes";
}

app.addEventListener("click", (e) => {
  const b = (e.target as Element).closest<HTMLElement>("[data-do]");
  if (b && b.getAttribute("aria-disabled") !== "true") void DO[b.dataset.do!](b.dataset.arg ?? "");
});
app.addEventListener("input", (e) => {
  const f = e.target as HTMLInputElement; if (!f.dataset.f) return;
  if (!busy) note = undefined; // it was about what stood here before
  form[f.dataset.f] = f.type === "checkbox" ? (f.checked ? "yes" : "") : f.value;
  const paper = /^paper-(0x[0-9a-fA-F]{40})-/.exec(f.dataset.f); // a changed name has not been compared
  if (paper) { checked.delete(paper[1]); failed.delete(paper[1]); }
  render();
});
app.addEventListener("keydown", (e) => { // Enter in a field does what the button of its card does
  const f = e.target as HTMLElement; if ((e as KeyboardEvent).key !== "Enter" || f.tagName !== "INPUT" || f.dataset.f !== "pool") return;
  void DO.visit("");
});
addEventListener("hashchange", () => { if (!stay) note = undefined; stay = false; void go(); });
/** Others act too, so the page looks again every few seconds while somebody is looking at it. */
const again = () => setTimeout(async () => {
  if (!busy && at && pool && !document.hidden) { await refresh().then(details).catch(() => {}); render(); }
  again();
}, P.isMock ? 1000 : 9000);

render();
void (async () => {
  if (P.pending()) { busy = "Looking for your last transaction"; stage = "network"; render(); await P.finishPending(60_000).catch((e) => { note = { bad: true, ...explain(e) }; }); busy = stage = ""; }
  await resume(); await go(); await details().catch(() => {}); render(); again();
})();
