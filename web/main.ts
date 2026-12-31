import "@fontsource/spline-sans-mono/400.css";
import "./style.css";
import mark from "../landing/mark.svg?raw";
import type { Hex } from "viem";
import { canonicalize, checkSlots, evidenceHash, newSalt, rosterHashOf, slotsFor, toId } from "../lib/ids.js";
import { coin } from "./coin";
import { patch, patchSelf } from "./patch";
import { NEWCOMER, START } from "./story";
import { CAP, DRILLS, Setup, TICKET, connect, silence, type Chain, type Deployment } from "./chain";

type Supplier = {
  name: string; deps: string[]; seat: number; key: number; handles: Hex[];
  state: "draft" | "sealed" | "checked" | "assessed"; sent?: boolean;
  salt?: Hex; receipt?: Hex; advance?: bigint; paid?: bigint; hit?: boolean;
};
type Pick = { seat: number; slot: number };
type Drill = Pick & { collapsed: bigint; loss: bigint; members: number };
type Figures = { lent: bigint; peakLoss: bigint; peakCount: bigint; members: number };
type Reading = { label: string; handle: Hex; id?: boolean; value?: string };

/** A message written for the visitor. Anything else that goes wrong is shown as it came. */
class Stop extends Error { title: string; constructor(title: string, text: string) { super(text); this.title = title; } }

const usd = (v?: bigint) => (v === undefined ? "sealed" : `$${(v / 1_000000n).toLocaleString("en-US")}`);
const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-4)}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = (q: string) => document.querySelector(q) as HTMLElement;

let chain: Chain | undefined, deployment: Deployment | undefined;
/** True off the local chain: the encryption is real, but the keys in deployment.json are everyone's. */
let live: boolean | undefined;

let suppliers: Supplier[], drills: Drill[], reports: Figures[], readings: Reading[] | undefined;
let picked: Pick | undefined, sending: Pick | undefined, drillsLeft: bigint, cracks = 0;
let pool: boolean, paid: boolean, viewer: string, unfinished: string;
const make = ([name, deps]: [string, string[]], seat: number): Supplier => ({ name, deps: [...deps, "", "", ""].slice(0, 3), seat, key: seat + 2, state: "draft", handles: [] });
function reset() {
  suppliers = START.map(make); drills = []; reports = []; readings = undefined; picked = sending = undefined; drillsLeft = DRILLS;
  pool = paid = false; viewer = "lender"; unfinished = ""; halt = undefined;
}

let doing = ""; // the run going on, by name
let busy = "", spot: "say" | "ask" | "door" = "say"; // what is going on, and next to which control it is shown
let plan = 0, sentBefore = 0; // transactions this run needs, and how many there were before it
let begun = 0, usual = 0; // when this run started, and how many seconds it usually takes on the test network
let halt: { title: string; text: string; entry?: boolean } | undefined;
let stepped = 0; // when the present step of this run started
let resume = "", back = false; // the step that a reload cut short, and whether the page is back from one
let whole = false; // the ledger on a phone: everything, or only the latest

async function run(name: string, label: string, job: () => Promise<void>, { where = "say" as typeof spot, needs = 0, seconds = 0 } = {}) {
  if (busy) return;
  const again = !!unfinished && !!chain && where === "say";
  busy = label; doing = name; spot = where; halt = undefined;
  plan = again ? 0 : needs; sentBefore = chain?.log.length ?? 0;
  begun = stepped = Date.now(); usual = again ? 0 : seconds; back = false;
  render();
  try { if (again) await catchUp(); await job(); if (where !== "ask") { unfinished = resume; back = !!resume; resume = ""; } } catch (e: any) {
    if (!(e instanceof Stop)) console.error(e);
    halt = e instanceof Stop ? { title: e.title, text: e.message } : { title: "That did not go through.", text: explain(e) };
    if (where !== "ask") unfinished = name;
  }
  busy = "";
  render();
}
const step = (label: string) => { busy = label; stepped = Date.now(); render(); };
/** Seconds without any answer from the network during this run, or 0 if it is not worth mentioning yet. */
const quiet = () => { const s = Math.floor(Math.min(silence(), Date.now() - begun) / 1000); return s < 12 ? 0 : s; };

// A reload must not cost the visitor the pool: opening one takes minutes and test coins. This tab remembers
// where it was. The chain stays the judge, because every step looks there before it sends.
const MEMORY = "faultline-visit-1";
function remember() {
  if (!chain) return; // nothing is known yet, so what an earlier page left must stay
  try {
    if (!pool) return sessionStorage.removeItem(MEMORY);
    const cut = busy && spot === "say" ? doing : unfinished, log = chain.log.map(({ input, ...tx }) => tx);
    const all = { chainId: chain.chainId, address: chain.address, token: chain.token, names: [...chain.names], log, suppliers, drills, reports, picked, sending, drillsLeft: String(drillsLeft), paid, cut };
    sessionStorage.setItem(MEMORY, JSON.stringify(all, (_, v) => (typeof v === "bigint" ? { big: String(v) } : v)));
  } catch { /* storage is off or full: then a reload starts over, as it always did */ }
}
/** Takes up the pool this tab had before it was reloaded, if that pool is still there. */
async function recall(c: Chain) {
  let was: any;
  try { was = JSON.parse(sessionStorage.getItem(MEMORY) ?? "null", (_, v) => (typeof v?.big === "string" ? BigInt(v.big) : v)); } catch { return; }
  if (was?.chainId !== c.chainId || !(await c.holds(was.address))) return;
  c.use(was.address, was.token);
  for (const [at, name] of was.names) c.names.set(at, name);
  c.log.push(...was.log);
  ({ suppliers, drills, reports, picked, sending, paid } = was);
  drillsLeft = BigInt(was.drillsLeft); cracks = drills.length; pool = true; resume = was.cut;
}

/** The contract's own error, a lost connection, or else whatever the error says. */
function explain(e: any): string {
  const own = e.metaMessages?.find((m: string) => m.startsWith("Error: "));
  if (own) return `The contract answered ${own.slice(7)}.`;
  return /HTTP request failed|failed to fetch|NetworkError|load failed|took too long/i.test(e.message) ? "The connection to the chain broke off." : e.shortMessage ?? e.message;
}

/** Reads are tied to our last confirmed transaction. When a run breaks off, another may have gone through
 *  without our hearing of it, and sending it again could use up a drill. So a second try waits for anything
 *  still under way and starts from a new connection, which looks at the newest block. */
async function catchUp() {
  step("Looking at what already went through");
  const old = chain!, next = await connect(deployment!);
  const count = (address: Hex, blockTag: "latest" | "pending") => next.pub.getTransactionCount({ address, blockTag });
  const underWay = async () => (await Promise.all(next.accounts.map(async ({ address: a }) => (await count(a, "pending")) > (await count(a, "latest"))))).some(Boolean);
  for (let n = 0; await underWay(); n++) {
    if (n === 20) throw new Stop("The network is still busy with the last step.", "Wait a minute, then try again.");
    await new Promise((done) => setTimeout(done, 2000));
  }
  if (pool) next.use(old.address, old.token);
  for (const [at, name] of old.names) next.names.set(at, name);
  next.log.push(...old.log);
  chain = next;
}

// ---------------------------------------------------------------- the flow
// Every step looks at the chain before it sends, so a run that stopped halfway can simply be run again.

const account = (s: Supplier) => chain!.accounts[s.key];
const names = (s: Supplier) => [...new Set(s.deps.filter((d) => d.trim()).map(canonicalize))];
async function standing(s: Supplier) {
  const [submitted, consented, assessed, opened, attested, claimed] = await chain!.read("memberStatus", [account(s).address]);
  return { submitted, consented, assessed, opened, attested, claimed } as Record<string, boolean>;
}

/** The hash of the members this page shows, worked out here. A supplier agrees to that list and no other,
 *  so a member slipped in behind its back stops everything instead of being accepted unseen. */
async function shownRoster(): Promise<Hex> {
  const c = chain!, shown = rosterHashOf({ chainId: c.chainId, pool: c.address, members: suppliers.map((s) => account(s).address) });
  if (shown !== (await c.read("rosterHash"))) {
    const there = (await c.read("roster")).length;
    throw new Stop("Nobody agreed.", `The pool's member list is not the one shown here${there === suppliers.length ? "" : `: it has ${there} members and this page shows ${suppliers.length}`}. No supplier agrees to a list it cannot see.`);
  }
  return shown;
}

async function admit(s: Supplier) {
  const c = chain!, at = account(s).address;
  c.names.set(at, s.name);
  if ((await c.read("roster")).includes(at)) return;
  step(`Verifier admits ${s.name}`);
  if (!(await c.read("nominated", [at]))) await c.write(c.lender, "nominate", [at]);
  await c.write(c.verifier, "admit", [at]);
}

/** What the verifier and this supplier share: the salt behind its unused slots and behind the evidence. */
const whose = (s: Supplier) => ({ pool: chain!.address, supplier: account(s).address, salt: s.salt! });

async function seal(s: Supplier) {
  const c = chain!, who = account(s);
  s.salt ??= newSalt(); // the verifier makes it and hands it over, before the supplier seals anything
  if (!(await standing(s)).submitted) {
    step(`${s.name} seals its dependencies`);
    const roster = await shownRoster();
    const e = await c.encrypt(who, [...slotsFor(names(s), whose(s)), TICKET].map((value) => ({ type: "euint64" as const, value })));
    const [i, j, k, l, advance] = e.encryptedValues;
    s.sent = true; // from here on its desk stays locked: what was sent cannot be changed
    remember();
    await c.write(who, "submit", [[i, j, k, l], advance, e.inputProof, roster]);
  }
  s.handles = await c.read("idHandles", [who.address]);
  s.state = "sealed";
}

/** The supplier opens its slots to the verifier, who compares them with its documents (here: the desk) and
 *  publishes a salted hash of what it saw. Every one of the four numbers has to be explained: as a name in the
 *  documents, or as a filler that the salt accounts for. Otherwise a supplier could hide a guess about
 *  somebody else among its fillers. A name that is missing from the documents too still goes unnoticed.
 *  The salt goes to that supplier's desk and nowhere else: whoever has it can test guesses at the names. */
async function prove(s: Supplier) {
  const c = chain!, who = account(s), { opened, attested } = await standing(s);
  if (!opened) { step(`${s.name} opens its slots to the verifier`); await c.write(who, "openToVerifier"); }
  if (!attested) {
    step(`Verifier checks ${s.name}`);
    const seen = await c.decrypt(c.verifier, s.handles), listed = names(s);
    const { ok, missing, unexplained } = checkSlots(seen as bigint[], listed, whose(s));
    if (!ok) throw new Stop("The verifier stopped.", missing.length ? `${s.name} did not submit ${missing[0]}.` : `${s.name} submitted ${unexplained === 1 ? "a number" : `${unexplained} numbers`} that nobody can explain.`);
    s.receipt = evidenceHash({ chainId: c.chainId, ...whose(s), names: listed }); remember();
    await c.write(c.verifier, "attest", [who.address, s.receipt]);
  }
  s.state = "checked";
}

async function assess() {
  const c = chain!;
  for (let i; (i = Number(await c.read("assessed"))) < suppliers.length; ) {
    step(`Checking ${suppliers[i].name} against the others, still encrypted`);
    await c.write(c.lender, "assessNext");
  }
  for (const s of suppliers) {
    if (s.advance === undefined) [s.advance] = (await c.decrypt(account(s), [await c.read("advanceHandle", [account(s).address])])) as bigint[];
    s.state = "assessed";
  }
  step("Lender reads the pool report");
  if ((await c.read("reportedFor")) !== (await c.read("rosterHash"))) await c.write(c.lender, "report");
  const { members, ...r } = await c.read("reportAt", [(await c.read("reportCount")) - 1n]);
  const [lent, peakLoss, peakCount] = (await c.decrypt(c.lender, [r.lent, r.peakLoss, r.peakCount])) as bigint[];
  reports = [...reports.filter((x) => x.members !== members), { lent, peakLoss, peakCount, members }];
}

/** What an entry will be sealed as, or why it cannot be. */
function reads(entry: string) {
  if (!entry.trim()) return { text: "unused: sealed as a filler number", bad: false };
  try { return { text: canonicalize(entry), bad: false }; } catch (e: any) { return { text: e.message as string, bad: true }; }
}
/** Names the first entry that cannot be read and goes to it. Nothing is sent before every entry is fine. */
function sound(list: Supplier[]) {
  for (const s of list) for (const [i, d] of s.deps.entries()) {
    const { text, bad } = reads(d);
    if (!bad) continue;
    spot = "say"; halt = { title: `Check ${s.name}, dependency ${i + 1}.`, text: `${text}${/[.?]$/.test(text) ? "" : "."} Nothing was sent.`, entry: true };
    render();
    const field = $(`[data-dep="${s.seat}.${i}"]`);
    field.scrollIntoView({ block: "center" }); field.focus({ preventScroll: true });
    return false;
  }
  return true;
}

/** Gas money for everyone, before anything else is sent. `need` is what the lender still has to spend, in gas. */
async function fuel(need: bigint) {
  const done = await chain!.fuel(need, (n) => { plan += n; step("Giving the suppliers gas money"); });
  if (done === undefined) throw new Stop("This demo is out of test coins.", "It runs on free test BNB, and the shared demo wallet has too little left. Nothing new was sent. Please try again later.");
}

const sealFive = () => sound(suppliers) && run("sealFive", "Opening the pool", async () => {
  if (!pool) { await fuel(33_000_000n); await chain!.open(); pool = true; drillsLeft = await chain!.read("drillsLeft"); }
  for (const s of suppliers) await admit(s);
  for (const s of suppliers) await seal(s);
  for (const s of suppliers) await prove(s);
  await assess();
  picked = { seat: 0, slot: await slotOfFirstName(suppliers[0]) };
}, { needs: chain!.isMock ? 40 : 41, seconds: 240 });

/** Suggests a slot to fail, using only what the first supplier can read about itself. */
async function slotOfFirstName(s: Supplier) {
  const [first] = names(s), mine = await chain!.decrypt(account(s), s.handles);
  return first ? Math.max(0, mine.indexOf(toId(first, chain!.address))) : 0;
}

/** Why the drill button rests, if it does. A pool has three drills for good, so none goes to an answer the page already has. */
function resting() {
  const n = suppliers.length;
  if (!drillsLeft) return "All three drills of this pool are used. They never refill.";
  if (drillsLeft === 1n && n === START.length) return "The last drill is kept for after a sixth supplier joins, so you can compare.";
  if (drills.some((d) => d.members === n && d.seat === picked!.seat && d.slot === picked!.slot)) return `This box has already failed with ${n} suppliers. Pick another${n === START.length ? ", or add a supplier" : ""}.`;
  return "";
}

const drill = () => run("drill", "Failing the dependency on ciphertext", async () => {
  const c = chain!, id = BigInt(drills.length);
  suppliers.forEach((s) => (s.hit = undefined));
  // One that went through but could not be read is read now. It is never sent twice.
  if ((await c.read("drillCount")) === id) {
    sending = { ...picked! }; remember();
    const e = await c.encrypt(c.lender, [{ type: "euint8", value: BigInt(sending.seat * 4 + sending.slot) }]);
    await c.write(c.lender, "drill", [e.encryptedValues[0], e.inputProof]);
  }
  drillsLeft = await c.read("drillsLeft");
  const d = await c.read("drillAt", [id]);
  const [collapsed, loss] = (await c.decrypt(c.lender, [d.collapsed, d.loss])) as bigint[];
  cracks++;
  for (const s of suppliers) {
    step(`${s.name} reads its own outcome`);
    [s.hit] = (await c.decrypt(account(s), [await c.read("hitHandle", [id, account(s).address])])) as boolean[];
  }
  drills.push({ ...sending!, collapsed, loss, members: d.members });
}, { seconds: 55 });

function invite() {
  suppliers.push(make(NEWCOMER, suppliers.length)); suppliers.forEach((s) => (s.hit = undefined));
  render();
  const strip = $(".cut"); // it stands at the far end, so bring that into view
  strip.scrollTo({ left: strip.scrollWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
const join = () => sound(suppliers.slice(-1)) && run("join", "Verifier admits the newcomer", async () => {
  const fresh = suppliers.at(-1)!;
  await admit(fresh);
  for (const m of suppliers.slice(0, -1)) {
    if ((await standing(m)).consented) continue;
    step(`${m.name} agrees to the new roster`);
    await chain!.write(account(m), "consent", [await shownRoster()]);
  }
  await seal(fresh);
  await prove(fresh);
  await assess();
  const told = [...drills].reverse().find((d) => d.collapsed);
  if (told) picked = { seat: told.seat, slot: told.slot }; // the same failure again, now for six
}, { needs: 13, seconds: 85 });

const payout = () => run("payout", "Setting every advance aside in one step", async () => {
  const c = chain!;
  await fuel(2_000_000n); // another visitor may have used the suppliers' gas money meanwhile
  if (!(await c.read("settledAt"))) await c.write(c.lender, "settle");
  for (const s of suppliers) {
    if (s.paid !== undefined) continue;
    step(`${s.name} collects`);
    if (!(await standing(s)).claimed) await c.write(account(s), "claim");
    [s.paid] = (await c.decrypt(account(s), [await c.read("drawnHandle", [account(s).address])])) as bigint[];
  }
  paid = true;
}, { needs: 1 + suppliers.length, seconds: 95 });

const asker = () => (viewer === "lender" ? chain!.lender : viewer === "verifier" ? chain!.verifier : viewer === "stranger" ? chain!.accounts[8] : account(suppliers[Number(viewer)]));
const tryReading = () => run("tryReading", "Asking the access list", async () => {
  const c = chain!, who = asker(), target = suppliers[0];
  readings?.forEach((x) => (x.value = undefined)); // the last answers do not count for this question
  const r = await c.read("reportAt", [(await c.read("reportCount")) - 1n]);
  readings = [
    ...target.handles.map((handle, i) => ({ label: `${target.name}, dependency ${i + 1}`, handle, id: true })),
    { label: `${target.name}, advance`, handle: await c.read("advanceHandle", [account(target).address]) },
    { label: "Total promised by the pool", handle: r.lent },
    { label: "Most behind one hidden dependency", handle: r.peakLoss },
  ];
  for (const x of readings) {
    step(`Asking for ${x.label}`);
    try {
      const [v] = (await c.decryptOnce(who, [x.handle])) as bigint[];
      x.value = x.id ? `id ${short(v.toString(16).padStart(16, "0"))}` : usd(v);
    } catch (e: any) {
      if (!/not (authorized|allowed)|ACL|permission|unauthori[sz]ed/i.test(`${e.name} ${e.message}`)) throw e;
      x.value = "refused";
    }
  }
}, { where: "ask" });

/** Without a chain a visitor should learn what is wrong and whether they can do anything about it. */
const HOME = /^(localhost|.*\.local|\[::1\]|(127|10)(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})$/;
const open = () => run("open", "Connecting to the chain", async () => {
  const res = await fetch("./deployment.json").catch(() => undefined);
  const given: Deployment | undefined = res?.ok && res.headers.get("content-type")?.includes("json") ? await res.json().catch(() => {
    throw new Stop("This copy of the demo is not set up properly.", "Its settings file, deployment.json, has a typing mistake in it. Nothing was sent. Only the person who runs this page can fix it.");
  }) : undefined;
  const d = given ?? (HOME.test(location.hostname) ? { chainId: 31337 as const, rpc: `http://${location.hostname}:4245` } : undefined);
  deployment = d; live = d && d.chainId !== 31337;
  if (!d || (live && !d.mnemonic)) throw new Stop("This copy of the demo is not connected to a chain.", "So nothing can be sealed here. Below you can still see the five suppliers and what each one would seal.");
  try { const next = await connect(d); await recall(next); chain = next; } catch (e) {
    if (e instanceof Setup) throw new Stop(e.title, e.message);
    if (!live) throw new Stop("No local chain is running.", `Nothing answers at ${d.rpc}. Run "npm run demo" in the project folder, then try again.`);
    console.error(e);
    throw new Stop("The test network does not answer right now.", "This page is fine, but without the network nothing can be sealed. Wait a minute, then try again.");
  }
}, { where: "door" });

// ---------------------------------------------------------------- the page

function sentence() {
  if (halt && spot !== "ask") return `<strong>${esc(halt.title)}</strong> ${esc(halt.text)}`;
  if (busy && spot === "say") return `<strong>${esc(busy)}</strong><span class="dots" aria-hidden="true"></span>`;
  const n = suppliers.length, fresh = suppliers.at(-1)!, last = drills.at(-1);
  if (unfinished && chain && back) return "<strong>Your pool is still here.</strong> The page was reloaded in the middle of a step. You can carry on from there.";
  if (unfinished && chain) return "<strong>The last step stopped halfway.</strong> Try again to carry on from there.";
  if (paid) return `<strong>${usd(suppliers.reduce((a, s) => a + s.paid!, 0n))} paid out.</strong> ${suppliers.filter((s) => !s.paid).map((s) => esc(s.name)).join(", ") || "Nobody"} received nothing. On chain every payment looks the same.`;
  if (!pool) return `<strong>You are the lender.</strong> Five suppliers look independent, and each wants ${usd(TICKET)}. Do any of them rely on the same thing? They won't tell you.`;
  if (fresh.state === "draft") return `<strong>${esc(fresh.name)} wants to join.</strong> All five current suppliers must agree before it is analysed with them.`;
  if (last?.members === n) {
    const { lent } = reports.at(-1)!, now = share(last), was = drills.find((d) => d.seat === last.seat && d.slot === last.slot && d.members < n && d.collapsed);
    const moved = was && share(was) !== now ? `, ${now < share(was) ? "down" : "up"} from ${share(was)}%` : "";
    return last.collapsed
      ? `<strong>${last.collapsed} of ${n} collapse.</strong> ${usd(last.loss)} of the ${usd(lent)} committed (${now}%${moved}) sat on one dependency nobody could see.`
      : `<strong>Fewer than three collapse.</strong> The contract tells nobody who or how many: one or two could be singled out.`;
  }
  if (n > START.length) return `<strong>${esc(fresh.name)} was offered ${usd(fresh.advance)}.</strong> ${last ? "Run the same failure again and compare." : "Now pick a sealed box and fail it."}`;
  const refused = suppliers.filter((s) => s.advance === 0n);
  return refused.length
    ? `<strong>The pool refused ${refused.map((s) => esc(s.name)).join(" and ")}.</strong> Paying would put over ${usd(CAP)} behind one hidden dependency. Pick a sealed box and pretend it breaks.`
    : `<strong>Every advance fits under the ${usd(CAP)} limit.</strong> Pick a sealed box and pretend it breaks.`;
}
/** Per cent of the money committed at the time that stood behind the drilled dependency. */
function share(d: Drill) {
  const { lent } = reports.find((r) => r.members === d.members)!;
  return lent ? Number((d.loss * 1000n) / lent) / 10 : 0;
}

const button = (job: string, label: string, look = "go", off = false) => `<button class="${look}" data-do="${job}"${off ? ` aria-disabled="true"` : ""}>${label}</button>`;
function action() {
  if (!chain) return unfinished ? button("open", "Try again") : button("sealFive", "Seal and check five suppliers", "go", true);
  if (unfinished) return button(unfinished, back ? "Carry on" : "Try again") + button("restart", "Start over", "quiet");
  if (paid) return button("restart", "Start over");
  if (!pool) return button("sealFive", "Seal and check five suppliers");
  if (suppliers.at(-1)!.state === "draft") return button("join", "Get consent and add it");
  const done = drills.some((d) => d.members === suppliers.length);
  return button("drill", drills.length ? "Fail it again" : "Fail this dependency", `${done ? "quiet" : "go"} danger`, !!resting())
    + (suppliers.length === START.length ? button("invite", "Add an independent supplier", done ? "go" : "quiet") : button("payout", "Pay the advances", done ? "go" : "quiet"));
}
// During a run the buttons stay where they are and rest, so nothing jumps and the focus is not lost.
let offered = "";
const actions = () => (busy && offered ? offered.replace(/ aria-disabled="true"/g, "").replace(/<button /g, `<button aria-disabled="true" `) : (offered = action()));

/** How far this run is, so that a wait of minutes on a real network does not look like a page that hangs. */
function gauge() {
  const sent = Math.min(chain!.log.length - sentBefore, plan), gone = (Date.now() - begun) / 1000;
  // Reading the answers back takes time after the last transaction, so the bar is only full when the run ends.
  const part = live && usual ? Math.min(0.97, Math.max(gone / usual, plan ? (sent / plan) * 0.9 : 0)) : plan ? sent / plan : 0.5;
  const left = usual - gone, time = !live || !usual ? "" : left > 90 ? `about ${Math.round(left / 60)} minutes left` : left > 45 ? "about a minute left" : left > 5 ? "less than a minute left" : "the network is slow, still working";
  return `<span class="bar" aria-hidden="true"><i style="width:${(part * 100).toFixed(1)}%"></i></span>${[plan ? `${sent} of ${plan} transactions` : "", time].filter(Boolean).join(", ")}`;
}
setInterval(() => { if (busy) spot === "ask" ? patch($(".heard"), heard()) : patch($(".fine"), fine()); }, 1000);
/** A network that says nothing looks just like a page that hangs, so the page says which one it is. */
function silent() {
  const s = quiet();
  return s && `<b class="quiet-net">The network has not answered for ${s} seconds.</b> Still trying. Nothing is sent twice.${pool && s >= 45 ? " You can also reload this page: your pool is kept." : ""}`;
}

/** The line under the buttons. */
function fine() {
  if (busy && spot === "door") return silent() || `${busy}…`;
  if (busy && spot === "say") return silent() || gauge() + (live && Date.now() - stepped > 90_000 ? "<br>This step is taking longer than usual. Still waiting." : "");
  if (!chain || halt?.entry) return "";
  if (unfinished && !pool) return "Nothing was sealed yet, so this starts from the beginning.";
  if (unfinished) return unfinished === "drill" ? "If the drill went through, this reads its result. It never uses a second one." : "What already went through is not repeated.";
  if (paid) return "Your own balance fell once, by the total.";
  if (!pool) return live ? "About 4 minutes on a real test network. Keep this page open." : `You can change what they depend on <a href="#desk0">further down</a>.`;
  const fresh = suppliers.at(-1)!;
  if (fresh.state === "draft") return `What it depends on is <a href="#desk${fresh.seat}">at its desk</a>, if you want to change it first.`;
  return resting() || `Picked: ${esc(suppliers[picked!.seat].name)}, box ${picked!.slot + 1}. ${drillsLeft} of ${DRILLS} drills left, and they never refill.`;
}


/** The whole story in four steps, and where the visitor is in it. */
const STEPS = ["Seal the lists", "Fail a dependency", "Add a supplier", "Pay the advances"];
function steps() {
  const six = suppliers.length > START.length, sixth = six && suppliers.at(-1)!.state === "assessed";
  const done = [reports.length > 0, drills.length > 0, sixth, paid], at = paid ? -1 : six ? (sixth ? 3 : 2) : reports.length ? (drills.length ? 2 : 1) : 0;
  return `<ol class="steps" aria-label="The four steps">${STEPS.map((s, i) => `<li class="${done[i] ? "done" : ""}"${i === at ? ` aria-current="step"` : ""}><span>${i + 1}</span>${s}</li>`).join("")}</ol>`;
}

const fate = (s: Supplier) => (s.hit ? "down" : s.hit === false ? "up" : "");
const tall = (s: Supplier) => (s.advance === undefined ? 96 : s.advance === 0n ? 66 : 126);
function column(s: Supplier) {
  const word = s.state === "draft" ? `wants ${usd(TICKET)}` : s.advance !== undefined ? (s.advance ? `${usd(s.paid ?? s.advance)} ${s.paid === undefined ? "offered" : "paid"}` : "advance refused") : s.state === "sealed" ? "sealed" : "sealed and checked";
  return `<div class="col ${fate(s)} ${s.state}${busy && busy.includes(s.name) ? " now" : ""}" data-key="col${s.seat}" style="--tall:${tall(s)}px">
    <div class="works" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="plate"><h3>${esc(s.name)}</h3><p>${word}${s.hit ? `<b>collapsed</b>` : ""}</p></div>
    <div class="shaft">${[0, 1, 2, 3].map((i) => {
      const on = picked?.seat === s.seat && picked.slot === i, h = s.handles[i], shown = h ? `${h.slice(0, 10)}…` : "empty";
      return `<button class="slot ${on ? "on" : ""}" data-slot="${s.seat}.${i}" ${h && s.state === "assessed" ? (busy ? `aria-disabled="true"` : "") : "disabled"} aria-pressed="${on}" aria-label="${esc(s.name)}, sealed dependency ${i + 1}, ${shown}"><span>${shown}</span></button>`;
    }).join("")}</div>
  </div>`;
}

function desk(s: Supplier) {
  const field = (d: string, i: number) => {
    const { text, bad } = reads(d), at = `${s.seat}.${i}`;
    return `<label class="${bad ? "bad" : ""}"><input data-dep="${at}" value="${esc(d)}" placeholder="nothing" aria-label="${esc(s.name)} dependency ${i + 1}" aria-describedby="note${at}" ${bad ? `aria-invalid="true"` : ""} autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" enterkeyhint="done" /><small id="note${at}">${esc(text)}</small></label>`;
  };
  return `<div class="place" id="desk${s.seat}" data-key="desk${s.seat}">
    <fieldset class="desk" ${busy || s.sent || s.state !== "draft" ? "disabled" : ""}><legend>${esc(s.name)}</legend>${s.deps.map(field).join("")}</fieldset>
    ${s.state === "checked" || s.state === "assessed" ? `<details class="receipt"><summary>Verifier's receipt</summary><p>The verifier compared these names with documents and published <code>${short(s.receipt!)}</code>, a hash of the names and a salt. Only the verifier and ${esc(s.name)} have the salt. It proves later what was checked, and it accounts for the unused boxes, so no other name can hide in them:</p><p><code>${s.salt}</code></p></details>` : ""}
  </div>`;
}

function fault() {
  const live = suppliers.filter((s) => s.hit);
  if (!live.length) return "";
  const n = suppliers.length, at = (s: Supplier) => ((s.seat + 0.5) / n) * 1000;
  const pts: string[] = [];
  live.forEach((s, i) => {
    const x = at(s);
    if (i) { const p = at(live[i - 1]), w = x - p; pts.push(`${p + w * 0.3},${58}`, `${p + w * 0.42},${28}`, `${p + w * 0.6},${66}`, `${p + w * 0.72},${36}`); }
    pts.push(`${x},${46}`);
  });
  return `<svg class="fault" data-key="crack${cracks}" viewBox="0 0 1000 90" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.join(" ")}" vector-effect="non-scaling-stroke"/></svg>`;
}

/** Where the suppliers are a strip to swipe. Until there is a box to pick, the arrow keys need the strip itself. */
const narrow = matchMedia("(max-width: 820px)");

/** The line next to "Ask". */
function heard() {
  if (spot === "ask" && busy) return `${esc(busy)}<span class="dots" aria-hidden="true"></span>${quiet() ? " The network is not answering. Still trying." : ""}`;
  if (spot === "ask" && halt) return `<strong>${esc(halt.title)}</strong> ${esc(halt.text)}`;
  if (!reports.length) return "There is nothing to ask for until the five suppliers are sealed and checked.";
  if (!readings) return "";
  const who = askers().find(([id]) => id === viewer)![1], got = readings.filter((x) => x.value !== "refused").length;
  return `${esc(who)} can read ${got || "none"} of these ${readings.length}.`;
}
/** What each call does, in plain words. The contract's own name for it stays in the tooltip. */
const PLAIN: Record<string, string> = {
  "deploy test token": "Creates test money", mint: "Gets test money", "mint USDCMock": "Gets test money", approve: "Allows the exchange", "wrap into cUSDCMock": "Encrypts its money",
  "deploy Faultline": "Opens the pool", setOperator: "Lets the pool hold it", fund: "Pays into the pool", nominate: "Proposes a supplier", admit: "Admits a supplier", submit: "Seals its list",
  openToVerifier: "Opens its list to the verifier", attest: "Records the check", assessNext: "Compares, still encrypted", report: "Asks for the totals", drill: "Fails a dependency",
  "top up": "Gives an account gas money", consent: "Agrees to the newcomer", settle: "Sets every advance aside", claim: "Collects its advance",
};
const SCAN = "https://testnet.bscscan.com";
const askers = (): [string, string][] => [["lender", "Lender"], ["verifier", "Verifier"], ...suppliers.map((s): [string, string] => [String(s.seat), s.name]), ["stranger", "A stranger"]];

function page() {
  const n = suppliers.length, target = esc(suppliers[0].name), log = chain?.log ?? [];
  const r = reports.at(-1), before = reports.length > 1 ? reports[0] : undefined;
  const cell = (label: string, now?: string, was?: string) => `<div><dt>${label}</dt><dd>${now ?? `<em>after step 1</em>`}${was && was !== now ? `<s>${was}</s>` : ""}</dd></div>`;
  return `
  <header>
    <h1>${mark}Faultline</h1>
    <p class="tag">Finds the weak point your suppliers share, without opening their lists.</p>
    <p class="mode ${live === undefined ? "wait" : live ? "live" : "mock"}">${live ? "<b>Public demo on BSC testnet.</b> The encryption is real, but this demo's keys are public, so anyone can read what is sealed here. Do not enter real suppliers." : "<b>Mock mode.</b> Local chain. The contract logic is real; the encryption is simulated and the values are readable."}</p>
  </header>
  <main>
    ${steps()}
    <section class="say" aria-label="The story so far"><canvas class="coin" aria-hidden="true"></canvas><p role="status" aria-atomic="true">${sentence()}</p><div class="do"><div class="acts">${actions()}</div><div class="fine">${fine()}</div></div></section>
    <div class="strip">
      <div class="hint" aria-hidden="true"><span>Swipe to see all ${n}</span><span class="map">${suppliers.map((s) => `<i class="${fate(s)} ${s.state}" style="--tall:${tall(s)}px"></i>`).join("")}</span></div>
      <div class="land"><section class="cut" aria-label="Suppliers and their sealed dependencies" style="--n:${n}"${!reports.length && narrow.matches ? ` tabindex="0"` : ""}><h2 class="hide">The suppliers</h2><div class="cols">${suppliers.map(column).join("")}</div>${fault()}</section></div>
    </div>
    <dl class="figures">
      ${cell("Promised to suppliers", r && usd(r.lent), before && usd(before.lent))}
      ${cell("Most behind one hidden dependency", r && (r.peakCount ? usd(r.peakLoss) : "shared by fewer than 3"))}
      ${cell("Your limit for one dependency", usd(CAP))}
      ${cell("Drills left, they never refill", `${drillsLeft} of ${DRILLS}`)}
    </dl>
    <p class="aside">This demo plays everyone, so it can show each supplier's private result. A real lender sees only how many fall, the money behind them and the totals.</p>
    <section class="desks" style="--n:${n}"><h2>Each supplier's own desk</h2><p>Only the supplier and the verifier can read a desk. Different spellings of the same factory, port or cloud become one name before sealing. Everyone seals four entries, so nobody can count the real ones.</p>
      ${live ? `<p class="warn"><strong>Do not enter real suppliers.</strong> This demo's keys are public. Anyone can decrypt what you seal here, now or years from now.</p>` : ""}
      <div class="row">${suppliers.map(desk).join("")}</div></section>
    <div class="pair">
      <section class="read"><h2>Try to read it</h2><p>Pick anyone and ask for ${target}'s secrets. The contract decides who gets an answer.</p>
        <div class="ask"><select aria-label="Who is asking">${askers().map(([id, name]) => `<option value="${id}" ${id === viewer ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>${button("tryReading", "Ask", "quiet", !!busy || !reports.length)}</div>
        <div class="hear ${busy && spot === "ask" ? "asking" : ""}"><canvas aria-hidden="true"></canvas><div class="heard" role="status" aria-atomic="true">${heard()}</div></div>
        ${readings ? `<table class="answers"><tbody>${readings.map((x) => `<tr class="${!x.value ? "" : x.value === "refused" ? "no" : "yes"}"><th scope="row">${esc(x.label)}</th><td><code>${short(x.handle)}</code></td><td>${esc(x.value ?? (busy ? "…" : "no answer"))}</td></tr>`).join("")}</tbody></table>` : ""}
      </section>
      <section class="ledger ${whole ? "whole" : ""}"><h2>What the chain shows</h2><p>${live ? "Encrypted handles, proofs and salted hashes: no name and no amount in plain sight. Who took part, in what order and when is public. And with this demo's public keys, anyone can decrypt the rest." : "On this mock the call data also carries the plain values. On BSC testnet it carries ciphertext and a proof."}</p>
        <ol tabindex="0" aria-label="Transactions, newest first">${log.map((t) => `<li data-key="${t.hash}">${live ? `<a href="${SCAN}/tx/${t.hash}" target="_blank" rel="noopener"><code>${short(t.hash)}</code></a>` : `<code>${short(t.hash)}</code>`}<span title="${esc(t.what)}">${esc(PLAIN[t.what] ?? t.what)}</span><span>${esc(t.who)}</span><span>block ${t.block}</span></li>`).join("") || "<li>No transactions yet.</li>"}</ol>
        ${log.length > 6 ? button("fold", whole ? "Show the latest only" : `Show all ${log.length}`, "quiet fold") : ""}
      </section>
    </div>
  </main>
  <footer><p>Every supplier and amount here is made up.</p>${live && pool ? `<p><a href="${SCAN}/address/${chain!.address}" target="_blank" rel="noopener">See this pool on BscScan</a></p>` : ""}<p>Built on Zama's confidential contracts, for BNB Chain.</p></footer>`;
}

/** What the coin in the story shows. It follows what really happened, never a timer: the crack closes one step
 *  for each supplier whose list is on the chain, and breaks open when a drill makes suppliers collapse. */
function mood() {
  const n = suppliers.length, last = drills.at(-1);
  if (busy) return doing === "sealFive" ? `sealed${suppliers.filter((s) => s.state !== "draft").length}` : "loading";
  if (unfinished || !pool || suppliers.at(-1)!.state === "draft") return "open";
  if (paid) return "whole";
  if (last?.members === n) return last.collapsed ? `broken${cracks}` : "whole";
  return n > START.length || suppliers.every((s) => s.advance) ? "whole" : "open"; // open: the pool refused someone, so there is a fault
}
let story: ReturnType<typeof coin>, asking: ReturnType<typeof coin>;

function render() {
  const held = document.activeElement;
  patch($("#app"), page());
  story ??= coin($(".say canvas") as HTMLCanvasElement, 1.7); asking ??= coin($(".hear canvas") as HTMLCanvasElement, 1.3);
  if (spot === "ask") asking(busy ? "loading" : "open"); else story(mood());
  // A button that did its job can be gone. Keep the keyboard at the main action instead of the top of the page.
  if (held && !held.isConnected) $(".acts button")?.focus({ preventScroll: true });
  document.body.toggleAttribute("data-busy", !!busy);
  remember();
  edges();
}

/** On a phone the strip is wider than the window. Fade the side that has more, and mark on the small map
 *  which part is in view. */
function edges() {
  const { scrollLeft: from, scrollWidth: all, clientWidth: seen } = $(".cut"), rest = all - seen, map = $(".map");
  $(".strip").dataset.more = rest < 5 ? "" : `${from > 4 ? "left " : ""}${from < rest - 4 ? "right" : ""}`.trim();
  map.style.setProperty("--from", `${(from / all) * 100}%`); map.style.setProperty("--seen", `${(seen / all) * 100}%`);
}

const acts: Record<string, () => unknown> = {
  open, sealFive, drill, invite, join, payout, tryReading,
  restart: () => { reset(); render(); $(".cut").scrollTo({ left: 0 }); },
  fold: () => { whole = !whole; render(); },
};
document.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button");
  // The second half of a double click would press whatever button just took this one's place.
  if (!b || busy || b.getAttribute("aria-disabled") === "true" || e.detail > 1) return;
  if (b.dataset.do) acts[b.dataset.do]();
  else if (b.dataset.slot) { const [seat, slot] = b.dataset.slot.split(".").map(Number); picked = { seat, slot }; render(); }
});
document.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (!t.dataset.dep) return;
  const [seat, i] = t.dataset.dep.split(".").map(Number);
  suppliers[seat].deps[i] = t.value;
  if (halt?.entry) { halt = undefined; render(); } else patchSelf(t.closest(".place")!, desk(suppliers[seat]));
});
document.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement; // "Done" on a phone keyboard puts it away
  if (e.key === "Enter" && !e.isComposing && t.dataset?.dep && matchMedia("(pointer: coarse)").matches) t.blur();
});
document.addEventListener("change", (e) => { const t = e.target as HTMLSelectElement; if (t.tagName === "SELECT") { viewer = t.value; readings = undefined; if (spot === "ask") halt = undefined; render(); } });
document.addEventListener("scroll", (e) => { if ((e.target as HTMLElement).classList?.contains("cut")) edges(); }, { capture: true, passive: true });
addEventListener("resize", edges);

reset();
render();
open();
