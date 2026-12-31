// The security audit's attacks, each run against the present contract. "closed" tests repeat the attack
// and show that it learns nothing; "open" tests show what is still possible, so that the README cannot
// claim more than the code does.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, keccak256, stringToHex, zeroHash } from "viem";
import { canonicalize, checkSlots, evidenceHash, newSalt, slotsFor, toId } from "../lib/ids.js";
import { CAP, DAY, T, only, reverts, world, type Pool } from "../lib/world.js";

const w = await world();
const { s, lender, verifier } = w;
const M = 1_000000n; // one dollar
const [X, Z] = [777n, 4242n];
const at = (x: any) => x.account.address;
const five = (asks: bigint[], onX: number[] = []) => asks.map((requested, i) => ({ ids: onX.includes(i) ? only(X) : only(), requested }));

async function paid(asks: bigint[], onX: number[] = []) {
  const p = await w.pool();
  await p.join(five(asks, onX));
  await p.fund(1_000_000n * M);
  await p.settle();
  for (const x of p.members) await p.claim(x);
  return p;
}
/** What the lender's free money changes by while something happens, measured with its own key alone. */
async function watch(p: Pool, act: () => Promise<unknown>) {
  const before = await p.measure();
  await act();
  return (await p.measure()) - before;
}

describe("closed: names from the evidence hash", () => {
  it("cannot be found by hashing guesses, because the hash is salted", async () => {
    const p = await w.pool();
    await p.join(five(Array(5).fill(T)));
    await p.admit(s[5]);
    await p.submit(s[5], only(), T);
    await p.c.write.openToVerifier(p.as(s[5]));
    const names = ["GLN: 4012345-000009", "port:NLRTM"].map(canonicalize);
    const [supplier, pool, salt] = [at(s[5]), p.c.address, newSalt()];
    const hash = await p.c.write.attest([supplier, evidenceHash({ chainId: 31337, pool, supplier, salt, names })], p.as(verifier));
    const tx = await w.pub.getTransaction({ hash });
    assert.ok(!tx.input.includes(salt.slice(2)), "the salt stays off the chain");

    // The attacker has the event, public registries that contain the right names, and everything public.
    const [event] = await p.c.getEvents.Attested({ supplier });
    const glns = Array.from({ length: 60 }, (_, i) => { const b = String(401234499970 + i); const sum = [...b].reduce((a, c, k) => a + Number(c) * (k % 2 ? 3 : 1), 0); return `gln:${b}${(10 - (sum % 10)) % 10}`; });
    const ports = ["nlrtm", "sgsin", "nglos", "jpyok", "ghtem", "deham", "beanr", "cnsha", "uslax", "aejea"].map((x) => `port:${x}`);
    const salted = (text: string, guess: any) => keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "bytes32" }, { type: "string" }], [31337n, pool, supplier, guess, text]));
    const pad = (a: string) => `0x${a.slice(2).padStart(64, "0")}`;
    const forms = [(t: string) => keccak256(stringToHex(t)), ...[zeroHash, pad(pool), pad(supplier), keccak256(pool), keccak256(supplier)].map((g) => (t: string) => salted(t, g))];
    let tried = 0, hits = 0, control = 0;
    for (const a of glns) for (const b of ports) for (const text of [`${a}\n${b}`, `${b}\n${a}`]) {
      for (const f of forms) { tried++; if (f(text) === event.args.evidence) hits++; }
      if (salted(text, salt) === event.args.evidence) control++;
    }
    assert.deepEqual([tried, hits], [7200, 0]);
    assert.equal(control, 1, "the right names were among the guesses: whoever is given the salt can check them");
  });
});

describe("closed: advances and repayments from the lender's own balance", () => {
  const asks = [61_000n, 47_000n, 38_500n, 72_250n, 90_125n].map((x) => x * M);
  const total = asks.reduce((a, b) => a + b);

  it("shows the total of a settlement and nothing around any collection", async () => {
    const p = await w.pool();
    await p.join(five(asks, [0, 2, 3]));
    await p.fund(1_000_000n * M);
    const sent = Number(await w.pub.getTransactionCount({ address: at(lender) }));
    assert.equal(await watch(p, () => p.settle()), -total);
    for (const x of p.members) assert.equal(await watch(p, () => p.claim(x)), 0n);
    console.log(`      ${Number(await w.pub.getTransactionCount({ address: at(lender) })) - sent} lender transactions around five collections; learned: $${total / M} in all`);
    // The last step of the attack was to match one drill's loss with the advances. There are none to match.
    assert.deepEqual(await p.drill(0), { id: 0n, collapsed: 3n, loss: (61_000n + 38_500n + 72_250n) * M });
    assert.equal((await p.report()).lent, total, "the total is what the report says anyway");
  });

  it("does not show whether a supplier was refused", async () => {
    const p = await w.pool();
    await p.join(five(Array(5).fill(T), [0, 2, 4]));
    assert.equal((await p.mine(s[4])).advance, 0n);
    await p.fund(1_000_000n * M);
    await p.settle();
    const [refused, approved] = [await watch(p, () => p.claim(s[4])), await watch(p, () => p.claim(s[0]))];
    assert.deepEqual([refused, approved], [0n, 0n]);
  });

  it("shows three repayments as one sum, and none of them before", async () => {
    const p = await paid(asks, [0, 1, 2]);
    const { loss } = await p.drill(0);
    assert.equal(await watch(p, () => p.repay(s[0], 12_345n * M)), 0n);
    assert.equal((await p.drill(0)).loss, loss, "a drill does not show it early");
    assert.equal(await watch(p, () => p.repay(s[1], 500n * M)), 0n);
    assert.equal(await watch(p, () => p.repay(s[4], 7n * M)), 0n);
    const nobody = [{ ids: only(), requested: 0n }]; // a new member list allows a new report
    await p.join(nobody);
    assert.equal((await p.report()).lent, total, "nor does a report");
    assert.equal(await watch(p, () => p.release()), 12_852n * M);
    await p.join(nobody);
    assert.equal((await p.report()).lent, total - 12_852n * M);
  });
});

describe("closed: one repayment from figures taken before and after a release", () => {
  // Suppliers 0, 1 and 2 share X. Supplier 0 pays back together with 3 and 4, who have nothing to do with X.
  const asks = [61_000n, 47_000n, 38_500n, 22_250n, 40_125n].map((x) => x * M);
  const released = async () => {
    const p = await paid(asks, [0, 1, 2]);
    const before = [(await p.report()).peakLoss, (await p.drill(0)).loss];
    assert.deepEqual(before, Array(2).fill(asks[0] + asks[1] + asks[2]), "what the lender knows about X");
    for (const i of [0, 3, 4]) await p.repay(s[i], asks[i]);
    await p.release();
    return p;
  };
  it("gets no drill to compare with, because a release ends the drills", async () => {
    const p = await released();
    assert.equal(await p.c.read.drillsLeft(), 0n);
    await reverts(p.drill(0), "DrillBudgetSpent");
  });
  it("gets no new peak to compare with either", async () => {
    const p = await released();
    // A genuine user of X who works with the lender joins with more than supplier 0 has paid back.
    await p.join([{ ids: only(X), requested: 90_000n * M }]);
    assert.equal((await p.mine(s[5])).advance, 90_000n * M);
    const { lent, peakLoss, peakCount } = await p.report();
    assert.equal(peakLoss, asks[0] + asks[1] + asks[2], "not 175,500, which less 90,000 would give away the 61,000");
    assert.deepEqual([lent, peakCount], [asks[1] + asks[2] + 90_000n * M, 4n]);
  });
});

describe("closed: a guess hidden among the unused slots", () => {
  // Suppliers 1 and 2 are plants with genuine documents. Each hides a guess about supplier 0 in a slot that
  // should hold a filler. The verifier is honest. It sees four numbers and has to decide.
  const GUESS = "gln:4012345000009";
  type Check = (seen: bigint[], names: string[], whose: any) => boolean;
  const present: Check = (seen, names, whose) => names.every((n) => seen.includes(toId(n, whose.pool))); // the check until 31 December 2026
  const explained: Check = (seen, names, whose) => checkSlots(seen, names, whose).ok; // the check now
  async function attempt(check: Check, used: boolean, ask: bigint) {
    const p = await w.pool(), slots: bigint[][] = [], refused: number[] = [];
    const papers = [used ? [GUESS, "port:nlrtm"] : ["port:nlrtm"], ["cloud:aws/us-east-1"], ["port:deham"], ["port:sgsin"], ["cloud:hetzner/fsn1"]];
    const whose = papers.map((_, i) => ({ pool: p.c.address, supplier: at(s[i]), salt: newSalt() }));
    for (let i = 0; i < 5; i++) await p.admit(s[i]);
    for (let i = 0; i < 5; i++) {
      const ids = slotsFor(papers[i], whose[i]), real = papers[i].map((n) => toId(n, p.c.address));
      if (i === 1 || i === 2) ids[ids.findIndex((x: bigint) => !real.includes(x))] = toId(GUESS, p.c.address);
      slots.push(ids);
      await p.submit(s[i], ids, ask);
    }
    for (let i = 0; i < 5; i++) {
      await p.c.write.openToVerifier(p.as(s[i]));
      const seen = await Promise.all((await p.c.read.idHandles([at(s[i])])).map((h: any) => p.u64(h, verifier)));
      if (!check(seen, papers[i], whose[i])) { refused.push(i); continue; }
      await p.c.write.attest([at(s[i]), evidenceHash({ chainId: 31337, ...whose[i], names: papers[i] })], p.as(verifier));
    }
    return { p, refused, slot: 4 + slots[1].indexOf(toId(GUESS, p.c.address)) };
  }

  it("worked with the old check: one drill, or the two plants alone, told whether the guess was right", async () => {
    const byDrill = [], alone = [];
    for (const used of [true, false]) {
      const a = await attempt(present, used, T / 4n);
      await a.p.assess();
      byDrill.push((await a.p.drill(a.slot)).collapsed);
      const b = await attempt(present, used, T);
      await b.p.assess(s[8]);
      alone.push((await b.p.mine(s[2])).advance);
    }
    assert.deepEqual(byDrill, [3n, 0n], "the lender drills the hidden guess");
    assert.deepEqual(alone, [0n, T], "without the lender: the second plant is refused only if the guess is right");
  });
  for (const [how, ask] of [["with a drill by the lender", T / 4n], ["by the two plants alone", T]] as const)
    it(`is refused now, ${how}, and leaves nothing to read whether the guess is right or wrong`, async () => {
      for (const used of [true, false]) {
        const { p, refused, slot } = await attempt(explained, used, ask);
        assert.deepEqual(refused, [1, 2], "both plants, and nobody else");
        for (const x of [lender, s[1], s[2], s[8]]) await reverts(p.c.write.assessNext(p.as(x)), "EvidenceMissing(address)");
        for (const x of [s[1], s[2]]) assert.equal(BigInt(await p.c.read.advanceHandle([at(x)])), 0n, "there is no result to read");
        const e = await p.enc(lender, [{ type: "euint8", value: BigInt(slot) }]);
        await reverts(p.c.write.drill([e.encryptedValues[0], e.inputProof]), "AssessmentPending");
        for (const x of [s[1], s[2]]) await p.c.write.remove([at(x)], p.as(verifier));
        await reverts(p.c.write.assessNext(), "CohortTooSmall");
      }
    });
});

describe("closed: a supplier that lends the lender its own drill outcome", () => {
  // Supplier 1 really uses X and works with the lender. They want to know whether supplier 0 uses it too.
  const outcomes = async (p: Pool, slot: number) => {
    const { id, collapsed } = await p.drill(slot);
    const hit = await Promise.all(p.members.map(async (x: any) => p.bool(await p.c.read.hitHandle([id, at(x)]), x)));
    return { collapsed, hit };
  };
  it("is told nothing about a group of two, like the lender", async () => {
    const p = await w.pool();
    await p.join(five(Array(5).fill(T / 10n), [0, 1]));
    assert.deepEqual(await outcomes(p, 0), { collapsed: 0n, hit: Array(5).fill(false) }, "the slot they share");
    assert.deepEqual(await outcomes(p, 5), { collapsed: 0n, hit: Array(5).fill(false) }, "a slot only the friend itself uses");
  });
  it("is told that it falls once three do", async () => {
    const p = await w.pool();
    await p.join(five(Array(5).fill(T / 10n), [0, 1, 3]));
    assert.deepEqual(await outcomes(p, 0), { collapsed: 3n, hit: [true, true, false, true, false] });
  });
});

describe("closed: one supplier behind the pool's worst figure", () => {
  it("takes the peak only over dependencies with three users or more", async () => {
    const p = await w.pool();
    const big = 91_234n * M;
    await p.join(five([1_000n * M, 1_000n * M, 1_000n * M, big, 5_000n * M], [0, 1, 2]));
    assert.deepEqual(await p.report(), { lent: 99_234n * M, peakLoss: 3_000n * M, peakCount: 3n });
    const q = await w.pool();
    await q.join(five([1_000n * M, 1_000n * M, big, 0n, 0n], [0, 1]));
    assert.deepEqual(await q.report(), { lent: 93_234n * M, peakLoss: 0n, peakCount: 0n });
  });

  it("keeps that peak after everything is repaid, which is why it is called a peak", async () => {
    const p = await paid(Array(5).fill(60_000n * M), [0, 1, 2]);
    for (const x of p.members) await p.repay(x, 60_000n * M);
    await p.release();
    assert.deepEqual(await p.report(), { lent: 0n, peakLoss: 180_000n * M, peakCount: 3n });
  });
});

describe("closed: other findings", () => {
  it("allows no pool more than three drills", async () => {
    await reverts(w.pool({ budget: 4n }), "BadDrillBudget");
    const p = await w.pool();
    const names = ["port:nlrtm", "cloud:aws/us-east-1"];
    await p.join(Array.from({ length: 5 }, () => ({ ids: slotsFor(names, { pool: p.c.address, supplier: at(s[0]), salt: newSalt() }), requested: T / 4n })));
    for (let i = 0; i < 3; i++) await p.drill(i * 4);
    const e = await p.enc(lender, [{ type: "euint8", value: 12n }]);
    await reverts(p.c.write.drill([e.encryptedValues[0], e.inputProof]), "DrillBudgetSpent");
  });

  it("pays nothing out of a pool that has shrunk below five before it was settled", async () => {
    const p = await w.pool();
    const list = five(Array(5).fill(T));
    for (let i = 0; i < 5; i++) await p.admit(s[i]);
    for (let i = 0; i < 5; i++) await p.submit(s[i], list[i].ids, T);
    for (let i = 0; i < 5; i++) await p.verify(s[i]);
    await p.fund(500_000n * M);
    for (let i = 0; i < 5; i++) await p.c.write.assessNext(); // the first member takes one call, the next two take two
    assert.equal(await p.c.read.assessed(), 3n);
    for (let i = 0; i < 2; i++) await p.c.write.removeLast();
    p.members.splice(3);
    await reverts(p.settle(), "CohortTooSmall");
    const before = await w.balance(s[0]);
    await p.claim(s[0]);
    assert.equal(await w.balance(s[0]), before);
  });
});

describe("still open, and said so in the README", () => {
  it("OPEN: a verifier that vouches for numbers it cannot explain lets two planted suppliers test a guess", async () => {
    const p = await w.pool();
    await p.join([only(Z), only(), only(), only(Z), only(Z)].map((ids) => ({ ids, requested: 0n }))); // 4 and 5 are plants
    assert.equal((await p.drill(12)).collapsed, 3n, "three less two plants is one real user of Z");
  });

  it("OPEN: the advance of a supplier that joins alone is the difference between two totals", async () => {
    const p = await paid(Array(5).fill(T / 4n), [0, 1, 2]);
    const { lent } = await p.report();
    const before = await p.drill(0);
    await p.join([{ ids: only(X), requested: 43_210n * M }]);
    assert.equal(await watch(p, () => p.settle()), -43_210n * M);
    assert.equal((await p.report()).lent - lent, 43_210n * M);
    const after = await p.drill(0);
    assert.deepEqual([after.collapsed - before.collapsed, after.loss - before.loss], [1n, 43_210n * M], "and two drills show that it is in the group");
  });

  it("OPEN: suppliers that join together show as one sum, unless one of them tells the lender its own", async () => {
    const p = await paid(Array(5).fill(T));
    await p.join([31_000n, 43_210n].map((x) => ({ ids: only(), requested: x * M })));
    assert.equal(await watch(p, () => p.settle()), -74_210n * M);
  });

  it("OPEN: a repayment that nobody joins shows after 30 days", w.rewind(async () => {
    const p = await paid(Array(5).fill(T));
    await p.repay(s[2], 12_345n * M);
    await w.wait(30 * DAY);
    assert.equal(await watch(p, () => p.release()), 12_345n * M);
  }));

  it("OPEN: money that a supplier never collects shows 120 days after the settlement", w.rewind(async () => {
    const p = await w.pool();
    await p.join(five([T, T, 54_321n * M, T, T]));
    await p.fund(1_000_000n * M);
    await p.settle();
    for (const i of [0, 1, 3, 4]) await p.claim(s[i]);
    await w.wait(90 * DAY);
    assert.equal(await watch(p, () => p.lapse(s[2])), 0n, "not at once");
    await w.wait(30 * DAY);
    assert.equal(await watch(p, () => p.release()), 54_321n * M);
  }));

  it("OPEN: two suppliers who work with the lender can fill a batch and leave the third amount bare", async () => {
    const p = await paid(Array(5).fill(T));
    await p.repay(s[2], 12_345n * M);
    for (const friend of [s[0], s[1]]) await p.repay(friend, 0n);
    assert.equal(await watch(p, () => p.release()), 12_345n * M);
  });

  it("OPEN: a drill that returns a figure shows that the slot's owner is in the group", async () => {
    const p = await w.pool();
    await p.join(five(Array(5).fill(T / 4n), [0, 2, 4]));
    const { id, collapsed } = await p.drill(2 * 4);
    assert.equal(collapsed, 3n); // so supplier 3 is one of the three
    assert.equal(await p.bool(await p.c.read.hitHandle([id, at(s[0])]), s[0]), true); // and supplier 1, if it works with the lender, can say with what
    assert.equal((await p.drill(1 * 4)).collapsed, 0n);
  });

  it("OPEN: when all but one share a dependency, the total less the loss is that one's advance", async () => {
    const p = await w.pool();
    await p.join(five([10n, 20n, 30n, 40n, 57n].map((x) => x * M), [0, 1, 2, 3]));
    const [{ lent }, { collapsed, loss }] = [await p.report(), await p.drill(0)];
    assert.deepEqual([collapsed, lent - loss], [4n, 57n * M]);
  });
});
