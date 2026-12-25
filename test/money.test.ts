// The money: set aside together, collected, repaid, released in batches. And who can read what.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeFunctionData } from "viem";
import { CAP, DAY, T, only, reverts, world, type Pool } from "../lib/world.js";

const w = await world();
const { s, lender, verifier } = w;
const X = 777n;
const at = (x: any) => x.account.address;
const PLENTY = 1_000_000_000000n;
const MAX = 2n ** 64n - 1n;

/** Five suppliers asking for these amounts; the ones listed in `onX` share a dependency. */
async function assessed(asks: bigint[] = Array(5).fill(T), onX: number[] = [], opts = {}) {
  const p = await w.pool(opts);
  await p.join(asks.map((requested, i) => ({ ids: onX.includes(i) ? only(X) : only(), requested })));
  return p;
}
/** The same, with money in the pool and collected by everybody. */
async function paid(asks?: bigint[], onX?: number[]) {
  const p = await assessed(asks, onX);
  await p.fund(PLENTY);
  await p.settle();
  for (const x of p.members) await p.claim(x);
  return p;
}
const zero = { advance: 0n, due: 0n, owed: 0n, drawn: 0n };
/** What a transfer changed in somebody's balance. */
const change = async (x: any, act: () => Promise<unknown>) => { const before = await w.balance(x); await act(); return (await w.balance(x)) - before; };

describe("getting paid", () => {
  it("sets everything aside in one step, and a refused supplier looks like the others", async () => {
    const p = await assessed(undefined, [0, 1, 2]); // the third on X is refused
    assert.deepEqual(await p.mine(s[0]), { advance: T, due: T, owed: 0n, drawn: 0n });
    await p.fund(PLENTY);
    await p.settle();
    assert.deepEqual(await p.mine(s[0]), { advance: T, due: 0n, owed: T, drawn: 0n });
    assert.deepEqual(await p.mine(s[2]), zero);
    assert.equal((await p.books()).free, PLENTY - 4n * T);
    const cost: number[] = [];
    for (const [i, x] of p.members.entries()) assert.equal(await change(x, async () => cost.push((await p.claim(x)).globalHCU)), i === 2 ? 0n : T);
    assert.deepEqual(await p.mine(s[0]), { advance: T, due: 0n, owed: 0n, drawn: T });
    for (const x of p.members) assert.equal((await p.c.read.memberStatus([at(x)]))[5], true, "collected, as far as anyone can see");
    assert.equal(new Set(cost).size, 1, "the same work for each of them");
  });

  it("moves nothing when the pool is short, tells nobody, and works once there is more", async () => {
    const p = await assessed();
    await p.settle(); // no money at all
    await p.fund(5n * T - 1n);
    await p.settle(); // one unit short
    for (const x of p.members) assert.deepEqual(await p.mine(x), { advance: T, due: T, owed: 0n, drawn: 0n });
    assert.equal(await change(s[0], () => p.claim(s[0])), 0n);
    assert.equal((await p.books()).free, 5n * T - 1n, "nothing was taken from the lender either");
    await p.fund(1n);
    await p.settle();
    assert.equal(await change(s[0], () => p.claim(s[0])), T, "collecting too early did no harm");
    assert.equal((await p.books()).free, 0n);
  });

  it("settles twice and pays twice without moving anything twice", async () => {
    const p = await assessed();
    await p.fund(PLENTY);
    await p.settle();
    await p.settle();
    assert.equal((await p.books()).free, PLENTY - 5n * T);
    assert.equal(await change(s[0], () => p.claim(s[0])), T);
    assert.equal(await change(s[0], () => p.claim(s[0])), 0n);
    await p.settle();
    assert.equal(await change(s[0], () => p.claim(s[0])), 0n);
    assert.deepEqual(await p.mine(s[0]), { advance: T, due: 0n, owed: 0n, drawn: T });
  });

  it("pays only assessed members, and settles a newcomer without touching the rest", async () => {
    const p = await paid();
    await p.admit(s[5]);
    await reverts(p.claim(s[5]), "AssessmentPending");
    await reverts(p.settle(), "AssessmentPending");
    assert.equal(await change(s[0], () => p.repay(s[0], 1n)), -1n, "the others can still repay meanwhile");
    await p.submit(s[5], only(), T / 2n);
    await p.verify(s[5]);
    await p.agree();
    await p.assess();
    await p.settle();
    assert.equal((await p.books()).free, PLENTY - 5n * T - T / 2n);
    for (const [i, x] of p.members.entries()) assert.equal(await change(x, () => p.claim(x)), i === 5 ? T / 2n : 0n);
  });
});

describe("the lender's money", () => {
  it("withdraws what is free, and nothing at all when it asks for more", async () => {
    const p = await assessed();
    await p.fund(1000n);
    assert.equal(await change(lender, () => p.withdraw(400n)), 400n);
    assert.equal(await change(lender, () => p.withdraw(601n)), 0n);
    assert.equal(await change(lender, () => p.withdraw(MAX)), 0n);
    assert.equal(await change(lender, () => p.withdraw(600n)), 600n);
    assert.equal((await p.books()).free, 0n);
  });

  it("cannot reach money set aside for suppliers, nor repayments that are not released", async () => {
    const p = await assessed();
    await p.fund(6n * T);
    await p.settle();
    assert.equal(await change(lender, () => p.withdraw(T + 1n)), 0n, "the pool holds six, five are promised");
    assert.equal(await change(lender, () => p.withdraw(T)), T);
    await p.claim(s[0]);
    await p.repay(s[0], T);
    assert.equal(await change(lender, () => p.withdraw(1n)), 0n);
    for (const x of p.members.slice(1)) assert.equal(await change(x, () => p.claim(x)), T, "everybody else is still paid in full");
    const { free, incoming, holds } = await p.books();
    assert.deepEqual([free, incoming, holds], [0n, T, T]);
  });

  it("does not credit a deposit the lender could not pay", async () => {
    const p = await assessed();
    await p.fund(5n);
    const all = await w.balance(lender);
    assert.equal(await change(lender, async () => p.c.write.fund(await p.amount(lender, all + 1n), p.as(lender))), 0n);
    assert.equal((await p.books()).free, 5n);
  });
});

describe("paying back", () => {
  it("takes at most what was drawn, and only from somebody who has collected", async () => {
    const p = await assessed();
    await p.fund(PLENTY);
    await p.settle();
    await reverts(p.repay(s[0], 1n), "NotClaimed");
    await p.claim(s[0]);
    assert.equal(await change(s[0], () => p.repay(s[0], T / 4n)), -T / 4n);
    assert.deepEqual(await p.mine(s[0]), { advance: (3n * T) / 4n, due: 0n, owed: 0n, drawn: (3n * T) / 4n });
    assert.equal(await change(s[0], () => p.repay(s[0], MAX)), (-3n * T) / 4n, "asking for more takes only the rest");
    assert.deepEqual(await p.mine(s[0]), zero);
    await w.token.write.mint([at(s[0]), 5n]);
    assert.equal(await change(s[0], () => p.repay(s[0], MAX)), 0n, "and then nothing more");
    assert.equal((await p.books()).incoming, T);
  });

  it("cannot begin before the lender has paid in, so nobody can end its drills by then", w.rewind(async () => {
    const p = await assessed(undefined, [0, 1, 2]);
    const three = [s[0], s[1], s[2]];
    for (const x of three) await p.claim(x); // each collects nothing, which nobody can see
    await p.settle();
    await w.wait(91 * DAY);
    await p.settle();
    assert.equal(await p.c.read.settledAt(), 0n, "a pool without money has nothing to settle");
    for (const x of three) await reverts(p.repay(x, 0n), "NotClaimed");
    await reverts(p.release(), "BatchTooSmall");
    await reverts(p.lapse(s[0]), "TooEarly");
    assert.equal((await p.drill(0)).collapsed, 3n);
    // Once there is money they can, by paying back nothing. That is why a lender should drill first.
    await p.fund(PLENTY);
    await p.settle();
    for (const x of three) await p.repay(x, 0n);
    await p.release();
    assert.equal(await p.c.read.drillsLeft(), 0n);
    await reverts(p.drill(0), "DrillBudgetSpent");
  }));

  it("records nothing when the supplier does not hold the amount", async () => {
    const p = await paid();
    await w.give(s[0], s[8], (await w.balance(s[0])) - T + 1n);
    assert.equal(await change(s[0], () => p.repay(s[0], T)), 0n, "it holds one unit less than it wants to repay");
    assert.deepEqual(await p.mine(s[0]), { advance: T, due: 0n, owed: 0n, drawn: T });
    assert.equal((await p.books()).incoming, 0n);
  });

  it("releases a batch once three suppliers are in it, not one supplier three times", async () => {
    const p = await paid();
    await reverts(p.release(), "BatchTooSmall"); // nobody has repaid
    for (let n = 0; n < 3; n++) await p.repay(s[0], 1n);
    assert.equal(await p.c.read.repayers(), 1n);
    await reverts(p.release(), "BatchTooSmall");
    await p.repay(s[1], 10n);
    await reverts(p.release(), "BatchTooSmall");
    await p.repay(s[2], 100n);
    const { free } = await p.books();
    await p.release();
    assert.equal((await p.books()).free - free, 113n);
    assert.deepEqual([await p.c.read.batch(), await p.c.read.repayers(), await p.c.read.releaseAfter()], [2n, 0n, 0n]);

    await p.repay(s[0], 1n); // the next batch counts from nothing
    assert.equal(await p.c.read.repayers(), 1n);
    await reverts(p.release(), "BatchTooSmall");
  });

  it("releases a smaller batch 30 days after the last supplier joined it", w.rewind(async () => {
    const p = await paid();
    await w.wait(400 * DAY);
    await reverts(p.release(), "BatchTooSmall"); // an empty batch never comes due
    await p.repay(s[0], 1n);
    await w.wait(20 * DAY);
    await p.repay(s[1], 10n); // somebody new: the wait starts again
    const due = await p.c.read.releaseAfter();
    await w.wait(20 * DAY);
    await p.repay(s[1], 100n); // nobody new: it does not
    assert.equal(await p.c.read.releaseAfter(), due);
    await reverts(p.release(), "BatchTooSmall"); // 40 days after the first, 20 after the second
    await w.nextBlockAt(due - 1n);
    await reverts(p.c.write.releaseRepayments(p.as(s[9])), "BatchTooSmall");
    await w.nextBlockAt(due);
    const { free } = await p.books();
    await p.release();
    assert.equal((await p.books()).free - free, 111n);
  }));

  it("makes room under the covenant when the batch is released, and not before", async () => {
    const newcomer = async (p: Pool) => { await p.join([{ ids: only(X), requested: T }]); return (await p.mine(p.members.at(-1))).advance; };
    const p = await paid(undefined, [0, 1]); // X carries exactly the cap
    await p.repay(s[0], T);
    assert.equal(await newcomer(p), 0n, "a repayment that nobody can see yet");
    for (const i of [2, 3]) await p.repay(s[i], 1n);
    await p.release();
    assert.equal(await newcomer(p), T);
  });
});

describe("money nobody collects", () => {
  it("goes back after 90 days by the road of a repayment, and leaves collected money alone", w.rewind(async () => {
    const p = await assessed();
    await p.fund(PLENTY);
    await w.wait(100 * DAY);
    await reverts(p.lapse(s[0]), "TooEarly"); // nothing was ever settled
    await p.settle();
    await p.claim(s[1]);
    const settled = await p.c.read.settledAt();
    await w.wait(60 * DAY);
    await p.settle(); // calling it again with nothing to do does not extend the time
    assert.equal(await p.c.read.settledAt(), settled);
    await w.nextBlockAt(settled + 90n * BigInt(DAY) - 1n);
    await reverts(p.c.write.lapse([at(s[0])], p.as(lender)), "TooEarly");
    await w.nextBlockAt(settled + 90n * BigInt(DAY));
    await p.lapse(s[0]);
    await p.lapse(s[1]);
    assert.deepEqual(await p.mine(s[0]), zero);
    assert.deepEqual(await p.mine(s[1]), { advance: T, due: 0n, owed: 0n, drawn: T }, "it has its money already");
    assert.equal(await change(s[0], () => p.claim(s[0])), 0n);

    assert.equal(await p.c.read.repayers(), 0n, "a lapse is not somebody repaying");
    assert.equal(await change(lender, () => p.withdraw(PLENTY - 5n * T + 1n)), 0n, "and it is not free money yet");
    await reverts(p.release(), "BatchTooSmall");
    await w.wait(30 * DAY);
    await p.release();
    assert.equal((await p.books()).free, PLENTY - 4n * T);
    await reverts(p.c.write.lapse([at(s[8])]), "NotMember");
    await p.admit(s[5]);
    await reverts(p.c.write.lapse([at(s[5])]), "AssessmentPending");
  }));

  // Money can come within reach of a settlement in three ways. Each time the supplier gets its full 90 days.
  const newcomer = [{ ids: only(), requested: T }];
  const ways: Record<string, [bigint, (p: Pool) => Promise<unknown>, (p: Pool) => Promise<unknown>]> = {
    "a deposit": [T, async () => {}, (p) => p.fund(PLENTY)],
    "a newcomer": [PLENTY, async () => {}, (p) => p.join(newcomer)],
    "a release of repayments": [5n * T, async (p) => { for (const i of [0, 1, 2]) await p.claim(s[i]); await p.join(newcomer); await p.settle(); }, async (p) => { for (const i of [0, 1, 2]) await p.repay(s[i], T); await p.release(); }],
  };
  for (const [way, [first, prepare, more]] of Object.entries(ways)) it(`gives a full 90 days when ${way} lets a later settlement set money aside`, w.rewind(async () => {
    const p = await assessed();
    await p.fund(first);
    await p.settle();
    await prepare(p);
    const last = way === "a deposit" ? s[0] : s[5]; // the supplier that has to wait
    await w.wait(89 * DAY);
    await more(p);
    await p.settle();
    assert.equal((await p.mine(last)).owed, T);
    await w.wait(89 * DAY);
    await reverts(p.lapse(last), "TooEarly");
    assert.equal(await change(last, () => p.claim(last)), T);
  }));
});

describe("a token that calls back", () => {
  it("cannot get into the pool again while money is moving", async () => {
    const hostile = await w.viem.deployContract("ReentrantToken");
    const p = await w.pool({ at: hostile });
    await p.join(Array.from({ length: 5 }, () => ({ ids: only(), requested: T })));
    await hostile.write.mint([at(lender), PLENTY]);
    for (const x of [lender, s[0]]) await hostile.write.setOperator([p.c.address, 2 ** 47], p.as(x));
    const money = async (x: any) => p.amount(x, T);
    await p.c.write.fund(await money(lender), p.as(lender));
    await p.c.write.settle();
    await p.c.write.claim(p.as(s[0]));
    const tries: [string, any][] = [["fund", lender], ["withdraw", lender], ["claim", s[0]], ["repay", s[0]]];
    for (const again of ["settle", "releaseRepayments"]) {
      await hostile.write.callBack([encodeFunctionData({ abi: p.c.abi, functionName: again })]);
      for (const [fn, x] of tries) await reverts(p.c.write[fn](fn === "claim" ? [] : await money(x), p.as(x)), "ReentrancyGuardReentrantCall");
    }
    await hostile.write.callBack(["0x"]);
    for (const [fn, x] of tries) await p.c.write[fn](fn === "claim" ? [] : await money(x), p.as(x));
    await p.books();
  });
});

describe("who can read what", () => {
  it("lets every stored value be read by exactly the accounts in the README table, after every step", w.rewind(async () => {
    const p = await assessed(undefined, [0, 1, 2]); // supplier 2 is refused
    const c = p.c.read;
    const who: Record<string, string> = { lender: at(lender), verifier: at(verifier), stranger: at(s[10]), token: w.token.address };
    for (let i = 0; i < 6; i++) who[i] = at(s[i]);
    let checked = 0;
    const readable = async (what: string, h: any, ...expected: string[]) => {
      assert.notEqual(BigInt(h), 0n, what);
      assert.equal(await w.allowed(h, p.c.address), true, `the contract itself must keep access: ${what}`);
      assert.equal(await w.isPublic(h), false, what);
      const yes = await Promise.all(Object.values(who).map((a) => w.allowed(h, a as any)));
      assert.deepEqual(Object.keys(who).filter((_, i) => yes[i]).sort(), expected.sort(), what);
      checked++;
    };
    const everything = async (step: string) => {
      const [drills, reports] = [Number(await c.drillCount()), Number(await c.reportCount())];
      for (const [i, x] of p.members.entries()) {
        for (const h of await c.idHandles([at(x)])) await readable(`${step}: identifiers of ${i}`, h, "verifier", `${i}`);
        for (const get of ["advanceHandle", "dueHandle", "owedHandle", "drawnHandle"]) await readable(`${step}: ${get} of ${i}`, await c[get]([at(x)]), `${i}`);
        for (const secret of ["requested", "weight"]) await readable(`${step}: ${secret} of ${i}`, await p.memberHandle(x, secret));
        if (drills && i < 5) await readable(`${step}: outcome of ${i}`, await c.hitHandle([0n, at(x)]), `${i}`);
      }
      const shown = [];
      for (let k = 0; k < drills; k++) { const d = await c.drillAt([BigInt(k)]); shown.push(d.collapsed, d.loss); }
      for (let k = 0; k < reports; k++) { const r = await c.reportAt([BigInt(k)]); shown.push(r.lent, r.peakLoss, r.peakCount); }
      for (const h of shown) await readable(`${step}: a figure for the lender`, h, "lender");
      for (const secret of ["_free", "_incoming", "_peakLoss", "_peakOthers", "_carried", "_crowded", "_others"]) {
        const h = await p.handle(secret);
        await readable(`${step}: ${secret}`, h, ...(shown.includes(h) ? ["lender"] : [])); // the peak it was shown, until there is a new one
      }
    };
    const steps: [string, () => Promise<unknown>][] = [
      ["assessNext", async () => {}],
      ["drill", () => p.drill(0)],
      ["report", () => p.report()],
      ["fund", () => p.fund(PLENTY)],
      ["settle", () => p.settle()],
      ...[0, 1, 2, 3, 4].map((i): [string, () => Promise<unknown>] => [`claim by ${i}`, () => p.claim(s[i])]),
      ["repay", () => p.repay(s[0], T / 4n)],
      ["a newcomer", () => p.join([{ ids: only(X), requested: T }])],
      ["withdraw", () => p.withdraw(5n)],
      ["more repayments", async () => { for (const i of [1, 3]) await p.repay(s[i], T / 4n); }],
      ["releaseRepayments", () => p.release()],
      ["the second settle", () => p.settle()],
      ["lapse", async () => { await w.wait(90 * DAY); await p.lapse(s[5]); }],
    ];
    for (const [step, act] of steps) { await act(); await everything(step); }
    assert.ok(checked > 1000, `${checked}`);
  }));

  it("really refuses the others, also through a decryption request", async () => {
    const p = await assessed(undefined, [0, 1, 2]);
    const { id } = await p.drill(0);
    await p.report();
    const [ids, adv, hit, d, r] = [await p.c.read.idHandles([at(s[0])]), await p.c.read.advanceHandle([at(s[0])]), await p.c.read.hitHandle([id, at(s[0])]), await p.c.read.drillAt([id]), await p.c.read.reportAt([0n])];
    assert.equal(await p.u64(ids[0], s[0]), X);
    assert.equal(await p.u64(ids[0], verifier), X, "opened to the verifier");
    for (const who of [lender, s[1], s[9]]) for (const h of ids) await assert.rejects(p.u64(h, who));
    for (const who of [lender, verifier, s[1]]) { await assert.rejects(p.u64(adv, who)); await assert.rejects(p.bool(hit, who)); }
    for (const who of [verifier, s[0], s[9]]) for (const h of [d.collapsed, d.loss, r.lent, r.peakLoss, r.peakCount]) await assert.rejects(p.u64(h, who));
  });

  it("does not let the verifier read a slot before the supplier opens it", async () => {
    const p = await w.pool();
    for (let i = 0; i < 5; i++) await p.admit(s[i]);
    await p.submit(s[0], only(X), T);
    const [h] = await p.c.read.idHandles([at(s[0])]);
    await assert.rejects(p.u64(h, verifier));
    await p.c.write.openToVerifier(p.as(s[0]));
    assert.equal(await p.u64(h, verifier), X);
    await assert.rejects(p.u64(h, lender), "but never the lender");
  });

  it("shows that the mock, unlike the real network, puts plaintext in call data", async () => {
    const p = await w.pool();
    for (let i = 0; i < 5; i++) await p.admit(s[i]);
    await p.submit(s[0], [0xfeedfacecafebeefn, 1n, 2n, 3n], T);
    const block = await w.pub.getBlock({ includeTransactions: true });
    // The mock's "proof" carries the plaintext. This asserts that fact, so nobody mistakes the mock for privacy.
    assert.equal(block.transactions[0].input.includes("feedfacecafebeef"), true, "the MOCK leaks plaintext in calldata; a real relayer proof does not");
  });
});
