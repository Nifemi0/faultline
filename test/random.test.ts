// Random pools: the same moves on the contract and on the plaintext model, every value compared after
// every move. Every run of one SEED plays the same pools. To repeat one: SEED=... CASE=... npm test
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { reference } from "../lib/reference.js";
import { DAY, reverts, world } from "../lib/world.js";

const CASES = Number(process.env.CASES ?? 40);
const SEED = Number(process.env.SEED ?? 20261224);
const cases = process.env.CASE ? [Number(process.env.CASE)] : Array.from({ length: CASES }, (_, k) => k);

/** Its own stream of numbers for every case (mulberry32), so that a case can be repeated alone. */
function dice(seed: number, k: number) {
  let a = (Math.imul(seed, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca6b)) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const rnd = (n: number) => Math.floor(next() * n);
  return { rnd, pick: <X>(xs: readonly X[]): X => xs[rnd(xs.length)] };
}

const seen: Record<string, number> = {};
const count = (what: string, n = 1) => { seen[what] = (seen[what] ?? 0) + n; };

async function play(w: Awaited<ReturnType<typeof world>>, k: number, note: (move: string) => void) {
  const { rnd, pick } = dice(SEED, k);
  const { s, lender, wait } = w;
  const cap = BigInt(2 + rnd(1_000_000));
  const [p, m] = [await w.pool({ cap }), reference(cap)];
  const universe = 4 + rnd(24); // small universes force many overlaps, including duplicate slots
  const last = 5 + rnd(4);
  const supplier = () => ({
    ids: Array.from({ length: 4 }, () => BigInt(1 + rnd(universe))),
    // boundary values as well as random ones; some exceed the ticket limit or try to overflow
    requested: pick([cap / 2n, cap / 2n, cap / 2n, 0n, cap / 2n + 1n, 2n ** 64n - 1n, 2n ** 56n, BigInt(rnd(Number(cap))), BigInt(rnd(Number(cap)) >> 1), BigInt(rnd(Number(cap)) >> 1)]),
  });
  let drills = 3, reported = 0, purse = 0n, funded = false, settled = false;
  const wallets = s.map(() => 0n);

  const compare = async () => {
    const real = await p.books();
    assert.deepEqual({ rows: real.rows, free: real.free, incoming: real.incoming }, m.books());
    for (const e of m.exposures()) assert.ok(e <= cap, "the covenant is broken");
    assert.equal(real.holds, real.free + real.incoming + real.rows.reduce((a, r) => a + r.owed, 0n), "every unit in the pool is on the books");
    assert.equal(await w.clear(await w.token.read.confidentialBalanceOf([lender.account.address])) - before, purse, "the lender's own balance");
    for (const i of p.members.keys()) assert.equal(await w.clear(await w.token.read.confidentialBalanceOf([s[i].account.address])) - start[i], wallets[i], `the balance of supplier ${i}`);
  };
  const [before, ...start] = await Promise.all([lender, ...s].map(async (x) => w.clear(await w.token.read.confidentialBalanceOf([x.account.address]))));

  const join = async (n: number) => {
    const list = Array.from({ length: n }, supplier);
    note(`${n} suppliers join`);
    await p.join(list);
    for (const x of list) {
      m.join(x);
      const got = m.members.at(-1)!;
      if (got.advance === 0n && x.requested > 0n && x.requested <= cap / 2n) count("refused by the covenant");
    }
    for (const [i, x] of m.members.entries()) assert.equal((await p.mine(s[i])).advance, x.advance, `supplier ${i} reads its advance`);
  };
  // The mock's reading permits last a year from the real date. Past that nothing could be compared.
  const pass = async (what: string, days: number) => {
    if ((await w.now()) + days * DAY > Date.now() / 1000 + 350 * DAY) return;
    note(what);
    await wait(days * DAY);
  };
  const moves: Record<string, () => Promise<unknown>> = {
    async fund() { const x = pick([1n, cap, cap * 8n, BigInt(rnd(Number(cap)))]); note(`fund ${x}`); await p.fund(x); m.fund(x); funded = true; },
    async plenty() { note("fund plenty"); await p.fund(cap * 8n); m.fund(cap * 8n); funded = true; },
    async withdraw() {
      const { free } = m.books();
      const x = pick([free, free + 1n, free / 2n, 2n ** 64n - 1n, 0n]);
      note(`withdraw ${x} of ${free}`);
      await p.withdraw(x);
      purse += m.withdraw(x);
    },
    async settle() {
      note("settle");
      const short = m.books().free;
      await p.settle();
      m.settle();
      settled = funded;
      assert.equal((await p.c.read.settledAt()) > 0n, settled, "settledAt before any money");
      count(m.members.some((x) => x.due > 0n) ? "settlements that found too little money" : m.books().free < short ? "settlements that moved money" : "settlements with nothing to do");
    },
    async claim() {
      const i = rnd(p.members.length);
      note(`claim by ${i}`);
      await p.claim(s[i]);
      const sent = m.claim(i);
      wallets[i] += sent;
      if (sent) count("claims that paid out");
    },
    async repay() {
      const i = rnd(p.members.length);
      const { drawn } = m.members[i];
      const x = pick([drawn, drawn, drawn + 1n, drawn / 2n, 2n ** 64n - 1n, 0n]);
      note(`repay ${x} by ${i}, who has drawn ${drawn}`);
      if (!settled || !(await p.c.read.memberStatus([s[i].account.address]))[5]) return reverts(p.repay(s[i], x), "NotClaimed");
      const wallet = await w.clear(await w.token.read.confidentialBalanceOf([s[i].account.address]));
      await p.repay(s[i], x);
      const sent = m.repay(i, x, wallet, await w.now());
      wallets[i] -= sent;
      if (sent) count("repayments");
    },
    async release() {
      note("release");
      await wait(1);
      if (!m.mayRelease(await w.now())) return reverts(p.release(), "BatchTooSmall");
      await p.release();
      m.release();
      drills = 0;
      count("batches released");
    },
    async week() { await pass("a week passes", 7); },
    async month() { await pass("31 days pass", 31); },
    async quarter() { await pass("91 days pass", 91); },
    async lapse() {
      const i = rnd(p.members.length);
      note(`lapse ${i}`);
      const at = await p.c.read.settledAt();
      await wait(1);
      if (at === 0n || (await w.now()) < Number(at) + 90 * DAY) return reverts(p.lapse(s[i]), "TooEarly");
      if (m.members[i].owed) count("lapses that moved money");
      await p.lapse(s[i]);
      m.lapse(i, await w.now());
    },
    async drill() {
      assert.equal(await p.c.read.drillsLeft(), BigInt(drills));
      if (!drills) return reverts(p.drill(0), "DrillBudgetSpent");
      drills--;
      const slots = m.members.flatMap((x, i) => x.ids.map((_: bigint, b: number) => i * 4 + b));
      const crowded = slots.reduce((a, b) => (m.drill(b).collapsed > m.drill(a).collapsed ? b : a));
      const t = pick([crowded, crowded, pick(slots), pick(slots), slots.length, 255]);
      note(`drill ${t}`);
      const [got, want] = [await p.drill(t), m.drill(t)];
      assert.deepEqual([got.collapsed, got.loss], [want.collapsed, want.loss], "count and loss");
      for (const i of p.members.keys()) assert.equal(await p.bool(await p.c.read.hitHandle([got.id, s[i].account.address]), s[i]), want.hit[i], `the outcome of supplier ${i}`);
      if (want.collapsed) count("drills that returned a figure");
    },
    async report() {
      if (reported === p.members.length) return;
      reported = p.members.length;
      note("report");
      const want = m.report();
      assert.deepEqual(await p.report(), want);
      if (want.peakCount) count("reports with a peak");
    },
    async newcomer() { if (p.members.length < last) { await join(1 + rnd(last - p.members.length)); count("later arrivals"); } },
  };

  await join(5);
  await compare();
  // Some start in the usual order, so that enough pools get as far as repayments. Then anything goes.
  const usual = pick([
    [],
    ["report", "drill", "plenty", "settle", ...Array(6).fill("claim"), ...Array(5).fill("repay"), "release"],
    ["plenty", "settle", "claim", "claim", "quarter", "lapse", "lapse", "lapse", "month", "release"],
  ]);
  for (const move of [...usual, ...Array.from({ length: 12 }, () => pick(Object.keys(moves)))]) {
    await moves[move]();
    await compare();
  }
}

describe("random pools against the plaintext model", () => {
  it(`agree in ${cases.length === 1 ? `case ${cases[0]}` : `${cases.length} pools`} of seed ${SEED}`, async () => {
    let w = await world();
    for (const k of cases) {
      // The mock's reading permits last a year from the real date, and every pool moves the clock.
      if ((await w.now()) > Date.now() / 1000 + 100 * DAY) w = await world();
      const moves: string[] = [];
      try { await play(w, k, (move) => moves.push(move)); } catch (e: any) {
        throw new Error(`Case ${k} of seed ${SEED} failed. Repeat it with SEED=${SEED} CASE=${k} npm test\n${moves.join("; ")}\n${e.message}`, { cause: e });
      }
    }
    for (const [what, n] of Object.entries(seen).sort()) console.log(`      ${String(n).padStart(5)} ${what}`);
    if (cases.length >= 40) for (const what of ["refused by the covenant", "settlements that found too little money", "settlements that moved money", "claims that paid out", "repayments", "batches released", "lapses that moved money", "drills that returned a figure", "reports with a peak", "later arrivals"])
      assert.ok(seen[what], `no random pool had: ${what}`);
  });
});
