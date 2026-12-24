import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/spline-sans-mono/400.css";
import "./style.css";
import { keccak256, stringToHex } from "viem";
import { canonicalize, slotsFor, toId } from "../lib/ids.js";
import { CAP, TICKET, connect, type Chain, type Deployment } from "./chain";

type Supplier = {
  name: string; deps: string[]; seat: number; key: number;
  state: "draft" | "sealed" | "assessed"; handles: string[]; advance?: bigint; paid?: bigint; hit?: boolean;
};
type Drill = { seat: number; slot: number; collapsed: bigint; loss: bigint; members: number };
type Figures = { lent: bigint; worstLoss: bigint; worstCount: bigint; members: number };

// Starting inputs only. Every one can be edited before it is sealed, and nothing below this line
// depends on which names are shared: outcomes are read back from the contract.
const START: [string, string[]][] = [
  ["Harbor Metals", ["GLN: 4012345-000009", "port:NLRTM"]],
  ["Northgate Circuits", ["cloud:aws/us-east-1", "port:SGSIN", "gln:5412345000013"]],
  ["Ilara Components", ["gln:4012345000009", "Cloud: Google Cloud / europe-west1"]],
  ["Osei Packaging", ["port:NGLOS", "cloud:Amazon Web Services/us-east-1"]],
  ["Vantage Optics", ["gln:40 12345 00000 9", "port:JPYOK", "cloud:azure/westeurope"]],
];
const NEWCOMER: [string, string[]] = ["Tidewater Castings", ["port:GHTEM", "cloud:hetzner/hel1"]];

const usd = (v?: bigint) => (v === undefined ? "sealed" : `$${(v / 1_000000n).toLocaleString("en-US")}`);
const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-4)}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = (q: string) => document.querySelector(q) as HTMLElement;

let chain: Chain | undefined;
let suppliers: Supplier[] = [];
let drills: Drill[] = [];
let reports: Figures[] = [];
let picked: { seat: number; slot: number } | undefined;
let busy = "";
let error = "";
let drillsLeft = 12n;
let viewer = 0;
let paid = false;
let readings: { label: string; handle: string; value: string }[] | undefined;

const make = ([name, deps]: [string, string[]], seat: number): Supplier => ({ name, deps: [...deps, "", "", ""].slice(0, 3), seat, key: seat + 2, state: "draft", handles: [] });
const reset = () => { suppliers = START.map(make); drills = []; reports = []; picked = undefined; readings = undefined; viewer = 0; paid = false; };
const account = (s: Supplier) => chain!.accounts[s.key];

async function run(label: string, job: () => Promise<void>) {
  if (busy) return;
  busy = label; error = "";
  render();
  try { await job(); } catch (e: any) {
    console.error(e);
    error = e.metaMessages?.[0] ?? e.shortMessage ?? e.message;
  }
  busy = "";
  render();
}
const step = (label: string) => { busy = label; render(); };

// ---------------------------------------------------------------- the flow

async function admit(s: Supplier) {
  chain!.names.set(account(s).address, s.name);
  await chain!.write(chain!.lender, "nominate", [account(s).address]);
  await chain!.write(chain!.verifier, "admit", [account(s).address]);
}
async function seal(s: Supplier) {
  const names = s.deps.filter((d) => d.trim());
  const ids = slotsFor(names, chain!.address);
  // Shuffled, so position says nothing about which slots are real.
  for (let i = ids.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  const e = await chain!.encrypt(account(s), [...ids, TICKET].map((value) => ({ type: "euint64" as const, value })));
  const [a, b, c, d, q] = e.encryptedValues;
  await chain!.write(account(s), "submit", [[a, b, c, d], q, e.inputProof, await chain!.read("rosterHash")]);
  s.handles = await chain!.read("idHandles", [account(s).address]);
  s.state = "sealed";
}
async function assess() {
  for (let i; (i = Number(await chain!.read("assessed"))) < suppliers.length; ) {
    step(`Checking ${suppliers[i].name} against the others, still encrypted`);
    await chain!.write(chain!.lender, "assessNext");
  }
  for (const s of suppliers) {
    [s.advance] = (await chain!.decrypt(account(s), [await chain!.read("advanceHandle", [account(s).address])])) as bigint[];
    s.state = "assessed";
  }
  step("Lender reads the pool report");
  await chain!.write(chain!.lender, "report");
  const r = await chain!.read("reportAt", [(await chain!.read("reportCount")) - 1n]);
  const [lent, worstLoss, worstCount] = (await chain!.decrypt(chain!.lender, [r.lent, r.worstLoss, r.worstCount])) as bigint[];
  reports.push({ lent, worstLoss, worstCount, members: r.members });
}
const checkInputs = (list: Supplier[]) => list.forEach((s) => s.deps.filter((d) => d.trim()).forEach((d) => canonicalize(d)));

const sealFive = () => run("Opening the pool", async () => {
  checkInputs(suppliers);
  await chain!.open();
  for (const s of suppliers) { step(`Verifier admits ${s.name}`); await admit(s); }
  for (const s of suppliers) { step(`${s.name} seals its dependencies`); await seal(s); }
  await assess();
  picked = { seat: 0, slot: await slotOfFirstName(suppliers[0]) };
});

/** Suggests a slot to fail, using only what the first supplier can read about itself. */
async function slotOfFirstName(s: Supplier) {
  const [want] = slotsFor([s.deps.find((d) => d.trim()) ?? "port:NLRTM"], chain!.address);
  const mine = await chain!.decrypt(account(s), s.handles as any);
  return Math.max(0, mine.findIndex((v) => v === want));
}

const drill = () => run("Failing the dependency on ciphertext", async () => {
  const { seat, slot } = picked!;
  const e = await chain!.encrypt(chain!.lender, [{ type: "euint8", value: BigInt(seat * 4 + slot) }]);
  await chain!.write(chain!.lender, "drill", [e.encryptedValues[0], e.inputProof]);
  const id = (await chain!.read("drillCount")) - 1n;
  const d = await chain!.read("drillAt", [id]);
  const [collapsed, loss] = (await chain!.decrypt(chain!.lender, [d.collapsed, d.loss])) as bigint[];
  for (const s of suppliers) {
    step(`${s.name} reads its own outcome`);
    [s.hit] = (await chain!.decrypt(account(s), [await chain!.read("hitHandle", [id, account(s).address])])) as boolean[];
  }
  drillsLeft = await chain!.read("drillsLeft");
  drills.push({ seat, slot, collapsed, loss, members: d.members });
});

const invite = () => { suppliers.push(make(NEWCOMER, suppliers.length)); suppliers.forEach((s) => (s.hit = undefined)); render(); $(".desk:last-child input")?.focus({ preventScroll: true }); };
const join = () => run("Verifier admits the newcomer", async () => {
  const s = suppliers.at(-1)!;
  checkInputs([s]);
  await admit(s);
  const roster = await chain!.read("rosterHash");
  for (const m of suppliers.slice(0, -1)) { step(`${m.name} agrees to the new roster`); await chain!.write(account(m), "consent", [roster]); }
  step(`${s.name} seals its dependencies`);
  await seal(s);
  await assess();
});

/** Each supplier opens its slots to the verifier, who compares them with its documents (here: the
 *  desk entries) before the pool pays. This catches a wrong entry, not one missing from both. */
const payout = () => run("Suppliers open their slots to the verifier", async () => {
  const c = chain!;
  for (const s of suppliers) {
    step(`Verifier checks ${s.name}`);
    await c.write(account(s), "openToVerifier");
    const opened = await c.decrypt(c.verifier, s.handles as any);
    const names = s.deps.filter((d) => d.trim()).map(canonicalize);
    const missing = names.find((n) => !opened.includes(toId(n, c.address)));
    if (missing) throw new Error(`${s.name} did not submit ${missing}`);
    await c.write(c.verifier, "attest", [account(s).address, keccak256(stringToHex(names.join("\n")))]);
    step(`${s.name} collects`);
    const before = await c.balanceOrZero(account(s));
    await c.write(account(s), "claim");
    s.paid = (await c.balance(account(s))) - before;
  }
  paid = true;
});

const tryReading = () => run("Asking the access list", async () => {
  const who = [chain!.lender, chain!.verifier, ...suppliers.map(account), chain!.accounts[8]][viewer];
  const target = suppliers[0];
  const rows: [string, any][] = [
    ...target.handles.map((h, i): [string, any] => [`${target.name}, dependency ${i + 1}`, h]),
    [`${target.name}, advance`, await chain!.read("advanceHandle", [account(target).address])],
  ];
  if (reports.length) {
    const r = await chain!.read("reportAt", [BigInt(reports.length - 1)]);
    rows.push(["Pool total committed", r.lent], ["Worst single dependency", r.worstLoss]);
  }
  const out = [];
  for (const [label, handle] of rows) {
    let value = "refused";
    try {
      const [v] = await chain!.decrypt(who, [handle]);
      value = label.includes("dependency ") && !label.startsWith("Worst") ? `id ${(v as bigint).toString(16)}` : usd(v as bigint);
    } catch (e: any) {
      if (!/not (authorized|allowed)|ACL|permission|unauthori[sz]ed/i.test(`${e.name} ${e.message}`)) throw e;
    }
    out.push({ label, handle, value });
  }
  readings = out;
});

// ---------------------------------------------------------------- the page

function sentence() {
  if (error) return `<strong>That did not go through.</strong> ${esc(error)}`;
  if (busy) return `${esc(busy)}<span class="dots"></span>`;
  if (paid) return `<strong>${usd(suppliers.reduce((a, s) => a + s.paid!, 0n))} paid out.</strong> ${suppliers.filter((s) => !s.paid).map((s) => esc(s.name)).join(", ") || "Nobody"} received nothing. On chain every payment looks the same.`;
  const last = drills.at(-1);
  const fresh = suppliers.at(-1)!;
  if (suppliers[0].state === "draft") return "Five suppliers look independent. Each one names what it depends on, privately. Edit any of them, then seal.";
  if (fresh.state === "draft") return `${esc(fresh.name)} wants to join. All five current suppliers must agree before it is analysed with them.`;
  if (last && last.members === suppliers.length && suppliers.some((s) => s.hit !== undefined)) {
    const share = reports.at(-1)!.lent ? Number((last.loss * 1000n) / reports.at(-1)!.lent) / 10 : 0;
    return last.collapsed
      ? `<strong>${last.collapsed} of ${last.members} collapse.</strong> ${usd(last.loss)} of the ${usd(reports.at(-1)!.lent)} committed (${share}%) sat on one dependency nobody could see.`
      : `<strong>Fewer than three collapse.</strong> The contract will not say how many: a count of one or two could identify a supplier.`;
  }
  const refused = suppliers.filter((s) => s.advance === 0n);
  if (fresh.seat === 5) return `${esc(fresh.name)} was offered ${usd(fresh.advance)}. Run the same failure again and compare.`;
  return refused.length
    ? `The pool refused ${refused.map((s) => esc(s.name)).join(" and ")}: paying would put more than ${usd(CAP)} behind one hidden dependency. Now pick a sealed slot and fail it.`
    : `Every advance fits under the ${usd(CAP)} limit. Pick a sealed slot and fail it.`;
}

function action() {
  const fresh = suppliers.at(-1)!;
  if (!chain) return "";
  if (suppliers[0].state === "draft") return `<button class="go" data-do="sealFive">Seal and check five suppliers</button>`;
  if (fresh.state === "draft") return `<button class="go" data-do="join">Get consent and add it</button>`;
  if (fresh.state !== "assessed") return `<button class="go" data-do="restart">Start over</button>`;
  const done = drills.some((d) => d.members === suppliers.length);
  const fail = `<button class="${done ? "quiet" : "go"} danger" data-do="drill" ${picked && drillsLeft ? "" : "disabled"}>${drills.length ? "Fail it again" : "Fail this dependency"}</button>`;
  const add = suppliers.length === 5 ? `<button class="${done ? "go" : "quiet"}" data-do="invite">Add an independent supplier</button>` : `<button class="${done ? "go" : "quiet"}" data-do="payout">Verify and pay</button>`;
  if (paid) return `<button class="go" data-do="restart">Start over</button>`;
  return fail + add;
}

function column(s: Supplier) {
  const state = s.hit ? "down" : s.hit === false ? "up" : "";
  const tall = s.advance === undefined ? 96 : s.advance === 0n ? 66 : 126;
  return `<div class="col ${state} ${s.state}" style="--tall:${tall}px">
    <div class="works" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="plate"><h3>${esc(s.name)}</h3><p>${s.state === "draft" ? "not sealed yet" : s.advance === undefined ? "sealed" : s.advance === 0n ? "advance refused" : `${usd(s.paid ?? s.advance)} ${s.paid === undefined ? "offered" : "paid"}`}${s.hit ? `<b>collapsed</b>` : ""}</p></div>
    <div class="shaft">${[0, 1, 2, 3].map((i) => {
      const on = picked?.seat === s.seat && picked.slot === i;
      const h = s.handles[i];
      return `<button class="slot ${on ? "on" : ""}" data-slot="${s.seat}.${i}" ${h && s.state === "assessed" && !busy ? "" : "disabled"} aria-pressed="${on}" aria-label="${esc(s.name)}, sealed dependency ${i + 1}"><span>${h ? short(h) : "empty"}</span></button>`;
    }).join("")}</div>
  </div>`;
}

function desk(s: Supplier) {
  const locked = s.state !== "draft" || !!busy;
  return `<fieldset class="desk" ${locked ? "disabled" : ""}><legend>${esc(s.name)}</legend>${s.deps.map((d, i) => {
    let note = "unused: sealed as a random number", bad = false;
    if (d.trim()) try { note = canonicalize(d); } catch (e: any) { note = e.message; bad = true; }
    return `<label class="${bad ? "bad" : ""}"><input data-dep="${s.seat}.${i}" value="${esc(d)}" placeholder="nothing" aria-label="${esc(s.name)} dependency ${i + 1}" spellcheck="false" /><small>${esc(note)}</small></label>`;
  }).join("")}</fieldset>`;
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
  return `<svg class="fault" viewBox="0 0 1000 90" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.join(" ")}" vector-effect="non-scaling-stroke"/></svg>`;
}

function render() {
  const keep = (document.activeElement as HTMLElement)?.dataset?.dep;
  const caret = (document.activeElement as HTMLInputElement)?.selectionStart;
  const mock = chain?.isMock ?? true;
  const people = ["Lender", "Verifier", ...suppliers.map((s) => s.name), "A stranger"];
  const r = reports.at(-1), before = reports.length > 1 ? reports[0] : undefined;
  const cell = (label: string, now?: string, was?: string) => `<div><dt>${label}</dt><dd>${now ?? "not read yet"}${was && was !== now ? `<s>${was}</s>` : ""}</dd></div>`;
  $("#app").innerHTML = `
  <header>
    <h1>Faultline</h1>
    <p class="tag">Your backup plan has the same point of failure as your original plan.</p>
    <p class="mode ${mock ? "mock" : ""}">${mock ? "<b>Mock mode.</b> Local chain. The contract logic is real; the encryption is simulated and the values are readable." : "<b>BSC testnet.</b> Zama Protocol, chain 97."}</p>
  </header>
  <main>
    <section class="say" aria-live="polite"><p>${sentence()}</p><div class="acts">${busy ? "" : action()}</div></section>
    <section class="cut" aria-label="Suppliers and their sealed dependencies" style="--n:${suppliers.length}">
      <div class="cols">${suppliers.map(column).join("")}</div>${fault()}
    </section>
    <dl class="figures">
      ${cell("Committed by the pool", r && usd(r.lent), before && usd(before.lent))}
      ${cell("Most money behind one dependency", r && (r.worstCount ? usd(r.worstLoss) : "shared by fewer than 3"))}
      ${cell("Limit set by the lender", usd(CAP))}
      ${cell("Drills left, for good", String(drillsLeft))}
    </dl>
    <p class="aside">This browser holds every demo key, so it can show each supplier's private outcome. The lender alone sees only the count, the loss and the totals.</p>
    <section class="desks" style="--n:${suppliers.length}"><h2>Each supplier's own desk</h2><p>Only that supplier sees its names. Different spellings are brought to one form before sealing. Every supplier submits four slots, so nobody learns how many are real.</p><div class="row">${suppliers.map(desk).join("")}</div></section>
    <div class="pair">
      <section class="read"><h2>Try to read it</h2><p>Pick anyone and ask for ${esc(suppliers[0].name)}'s data. The contract's access list answers.</p>
        <div class="ask"><select aria-label="Who is asking">${people.map((p, i) => `<option value="${i}" ${i === viewer ? "selected" : ""}>${esc(p)}</option>`).join("")}</select><button class="quiet" data-do="tryReading" ${suppliers[0].state === "assessed" && !busy ? "" : "disabled"}>Ask</button></div>
        ${readings ? `<table class="answers"><tbody>${readings.map((x) => `<tr class="${x.value === "refused" ? "no" : "yes"}"><th>${esc(x.label)}</th><td><code>${short(x.handle)}</code></td><td>${esc(x.value)}</td></tr>`).join("")}</tbody></table>` : ""}
      </section>
      <section class="ledger"><h2>What the chain shows</h2><p>${mock ? "On this mock the call data also carries the plain values. On BSC testnet it carries ciphertext and a proof." : "Handles and proofs. No names, no amounts."}</p>
        <ol>${(chain?.log ?? []).slice(0, 40).map((t) => `<li><code>${short(t.hash)}</code><span>${esc(t.what)}</span><span>${esc(t.who)}</span><span>block ${t.block}</span></li>`).join("") || "<li>No transactions yet.</li>"}</ol>
      </section>
    </div>
  </main>`;
  if (keep) { const el = document.querySelector(`[data-dep="${keep}"]`) as HTMLInputElement; el?.focus(); if (caret != null) el?.setSelectionRange(caret, caret); }
  document.body.toggleAttribute("data-busy", !!busy);
}

const acts: Record<string, () => unknown> = { payout, sealFive, drill, invite, join, tryReading, restart: () => { reset(); drillsLeft = 12n; error = ""; render(); } };
document.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest("button");
  if (!b || busy) return;
  if (b.dataset.do) acts[b.dataset.do]();
  else if (b.dataset.slot) {
    const [seat, slot] = b.dataset.slot.split(".").map(Number);
    picked = { seat, slot };
    render();
    (document.querySelector(`[data-slot="${b.dataset.slot}"]`) as HTMLElement)?.focus();
  }
});
document.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.dep) { const [s, i] = t.dataset.dep.split(".").map(Number); suppliers[s].deps[i] = t.value; render(); }
});
document.addEventListener("change", (e) => { const t = e.target as HTMLSelectElement; if (t.tagName === "SELECT") { viewer = Number(t.value); readings = undefined; render(); } });

reset();
render();
run("Connecting to the chain", async () => {
  const res = await fetch("./deployment.json").catch(() => undefined);
  const d: Deployment = res?.headers.get("content-type")?.includes("json") ? await res.json() : { chainId: 31337, rpc: "http://127.0.0.1:4245" };
  try { chain = await connect(d); } catch (e) { console.error(e); throw new Error(`No chain at ${d.rpc}. Run "npm run demo" and reload.`); }
});
