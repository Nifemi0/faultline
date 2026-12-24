import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toFunctionSelector } from "viem";
import { reference } from "../lib/reference.js";
import { CAP, T, world } from "./helpers.js";

const w = await world();
const { s, lender, verifier, token } = w;
const [X, Y] = [777n, 888n];
let uniq = 10_000n;
const only = (...ids: bigint[]) => [...ids, ...Array.from({ length: 4 - ids.length }, () => uniq++)];

/** Five suppliers, three of them (1, 3, 5) on X. */
async function five(opts = {}) {
  const p = await w.pool(opts);
  const members = [only(X), only(Y), only(X, Y), only(), only(X)].map((ids) => ({ ids, requested: T }));
  for (let i = 0; i < 5; i++) await p.admit(s[i]);
  for (let i = 0; i < 5; i++) await p.submit(s[i], members[i].ids, members[i].requested);
  return { ...p, members };
}
const reverts = (p: Promise<unknown>, name: string) =>
  assert.rejects(p, (e: any) => {
    const text = String(e.message + (e.details ?? ""));
    return text.includes(name) || text.includes(toFunctionSelector(`${name}()`)) || assert.fail(`expected ${name}, got ${text.slice(0, 400)}`);
  });

/** Decrypts everything the contract produced and compares it with the plaintext model. */
async function matches(p: any, members: any[], cap: bigint, drills: number[]) {
  const ref = reference({ members, cap });
  for (let i = 0; i < members.length; i++) assert.equal(await p.u64(await p.c.read.advanceHandle([s[i].account.address]), s[i]), ref.advance[i], `advance ${i}`);
  assert.deepEqual(await p.report(), ref.report);
  for (const e of ref.exposures) assert.ok(e <= cap, "covenant broken in the model");
  for (const t of drills) {
    const id = await p.drill(t);
    const want = ref.drill(Math.floor(t / 4), t % 4);
    const d: any = await p.c.read.drillAt([id]);
    assert.equal(await p.u64(d.collapsed, lender), want.collapsed, "collapsed");
    assert.equal(await p.u64(d.loss, lender), want.loss, "loss");
    for (let i = 0; i < members.length; i++) assert.equal(await p.bool(await p.c.read.hitHandle([id, s[i].account.address]), s[i]), want.hit[i], `hit ${i}`);
  }
  return ref;
}

describe("the demo, end to end", () => {
  it("fails a hidden dependency, three collapse, an independent supplier joins, reruns, money moves", async () => {
    const p = await five();
    await p.fund(1_000_000_000000n);
    await p.assessAll(s[9]); // anyone can push the assessment along
    const before = await matches(p, p.members, CAP, [0]);
    assert.deepEqual(before.advance, [T, T, T, T, 0n], "the third supplier on X would breach the covenant");
    assert.equal(before.drill(0, 0).collapsed, 3n);

    p.members.push({ ids: only(), requested: T });
    await p.admit(s[5]);
    await p.submit(s[5], p.members[5].ids, T);
    await reverts(p.c.write.assessNext(), "CohortIncomplete");
    for (let i = 0; i < 5; i++) await p.c.write.consent([await p.c.read.rosterHash()], p.as(s[i]));
    await p.assessAll();
    const after = await matches(p, p.members, CAP, [0]);
    assert.equal(after.advance[5], T);

    for (const i of [4, 5]) {
      await reverts(p.c.write.claim(p.as(s[i])), "NotAttested");
      await p.c.write.openToVerifier(p.as(s[i]));
      await p.c.write.attest([s[i].account.address, `0x${"11".repeat(32)}`], p.as(verifier));
      await w.track("claim", await p.c.write.claim(p.as(s[i])));
    }
    assert.equal(await p.balance(s[5]), T);
    assert.equal(await p.balance(s[4]), 0n);
    await reverts(p.c.write.claim(p.as(s[5])), "AlreadyPaid");

    await token.write.setOperator([p.c.address, 2 ** 47], p.as(s[5]));
    const e = await p.enc(s[5], [{ type: "euint64", value: 30_000_000000n }]);
    await w.track("repay", await p.c.write.repay([e.encryptedValues[0], e.inputProof], p.as(s[5])));
    assert.equal(await p.u64(await p.c.read.advanceHandle([s[5].account.address]), s[5]), 70_000_000000n);
    assert.equal(await p.balance(s[5]), 70_000_000000n);
    const over = await p.enc(s[5], [{ type: "euint64", value: 2n ** 64n - 1n }]);
    await p.c.write.repay([over.encryptedValues[0], over.inputProof], p.as(s[5]));
    assert.equal(await p.balance(s[5]), 0n, "repaying more than owed takes only what is owed");
  });

  it("records zero, not a debt, when the pool has no money", async () => {
    const p = await five();
    await p.assessAll();
    await p.c.write.openToVerifier(p.as(s[0]));
    await p.c.write.attest([s[0].account.address, `0x${"11".repeat(32)}`], p.as(verifier));
    await token.write.mint([lender.account.address, 1n]);
    await token.write.setOperator([p.c.address, 2 ** 47], p.as(lender));
    const e = await p.enc(lender, [{ type: "euint64", value: 1n }]);
    await p.c.write.fund([e.encryptedValues[0], e.inputProof], p.as(lender));
    await p.c.write.claim(p.as(s[0]));
    assert.equal(await p.u64(await p.c.read.advanceHandle([s[0].account.address]), s[0]), 0n);
  });
});

describe("encrypted result against the plaintext model", () => {
  const CASES = Number(process.env.CASES ?? 60);
  it(`agrees on ${CASES} random pools of 5 to 8 suppliers`, async () => {
    let seed = 20261224;
    const rnd = (n: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff), Math.floor((seed / 0x80000000) * n));
    let refused = 0, shared = 0, collapses = 0;
    for (let k = 0; k < CASES; k++) {
      const n = 5 + rnd(4);
      const universe = 4 + rnd(24); // small universes force many overlaps, including duplicate slots
      const cap = BigInt(2 + rnd(1_000_000));
      const members = Array.from({ length: n }, () => ({
        ids: Array.from({ length: 4 }, () => BigInt(1 + rnd(universe))),
        // boundary values as well as random ones; some exceed the ticket limit or try to overflow
        requested: [0n, cap / 2n, cap / 2n + 1n, 2n ** 64n - 1n, 2n ** 56n, BigInt(rnd(Number(cap)))][[1, 1, 1, 5, 5, 5, 0, 2, 3, 4][rnd(10)]],
      }));
      const p = await w.pool({ cap });
      for (let i = 0; i < n; i++) await p.admit(s[i]);
      for (let i = 0; i < n; i++) await p.submit(s[i], members[i].ids, members[i].requested);
      await p.assessAll();
      const ref = await matches(p, members, cap, [rnd(n * 4), rnd(n * 4)]);
      refused += ref.advance.filter((a, i) => a === 0n && members[i].requested > 0n && members[i].requested <= cap / 2n).length;
      if (ref.report.worstCount) shared++;
      if (ref.drill(0, 0).collapsed) collapses++;
    }
    console.log(`      ${CASES} pools: ${shared} with a dependency behind 3+, ${refused} advances refused by the covenant, ${collapses} where slot 0 hits 3+`);
    assert.ok(refused > 0 && shared > 0 && collapses > 0, "random cases must exercise the interesting paths");
  });
});

describe("who can read what", () => {
  it("keeps every handle from everyone without a right to it", async () => {
    const p = await five();
    await p.assessAll();
    const id = await p.drill(0);
    const ids: any[] = await p.c.read.idHandles([s[0].account.address]);
    assert.equal(await p.u64(ids[0], s[0]), X, "a supplier reads its own identifier");
    for (const who of [lender, verifier, s[1], s[9]]) for (const h of ids) await assert.rejects(p.u64(h, who));
    const adv = await p.c.read.advanceHandle([s[0].account.address]);
    for (const who of [lender, verifier, s[1]]) await assert.rejects(p.u64(adv, who));
    const hit = await p.c.read.hitHandle([id, s[0].account.address]);
    for (const who of [lender, verifier, s[1]]) await assert.rejects(p.bool(hit, who));
    const d: any = await p.c.read.drillAt([id]);
    for (const who of [verifier, s[0], s[9]]) await assert.rejects(p.u64(d.collapsed, who));
    await p.c.write.openToVerifier(p.as(s[0]));
    assert.equal(await p.u64(ids[0], verifier), X, "opened to the verifier");
    await assert.rejects(p.u64(ids[0], lender), "but not to the lender");
  });

  it("shows that the mock, unlike the real network, puts plaintext in call data", async () => {
    const p = await w.pool();
    const secret = 0xfeedfacecafebeefn;
    for (let i = 0; i < 5; i++) await p.admit(s[i]);
    await p.submit(s[0], [secret, 1n, 2n, 3n], T);
    const block = await w.pub.getBlock({ includeTransactions: true });
    const wrapped = block.transactions[0].input.includes("feedfacecafebeef");
    // The mock's "proof" carries the plaintext. This asserts that fact, so nobody mistakes the mock for privacy.
    assert.equal(wrapped, true, "the MOCK leaks plaintext in calldata; a real relayer proof does not");
  });

  it("restricts every role", async () => {
    const p = await five();
    await p.assessAll();
    const e = await p.enc(s[0], [{ type: "euint8", value: 0n }]);
    await reverts(p.c.write.drill([e.encryptedValues[0], e.inputProof], p.as(s[0])), "NotLender");
    await reverts(p.c.write.report(p.as(verifier)), "NotLender");
    await reverts(p.c.write.nominate([s[8].account.address], p.as(verifier)), "NotLender");
    await reverts(p.c.write.admit([s[8].account.address], p.as(lender)), "NotVerifier");
    await reverts(p.c.write.admit([s[8].account.address], p.as(verifier)), "NotNominated");
    await reverts(p.c.write.consent([await p.c.read.rosterHash()], p.as(s[8])), "NotMember");
    await reverts(p.c.write.claim(p.as(lender)), "NotMember");
    await reverts(p.c.write.attest([s[0].account.address, `0x${"11".repeat(32)}`], p.as(lender)), "NotVerifier");
    await reverts(p.c.write.attest([s[0].account.address, `0x${"11".repeat(32)}`], p.as(verifier)), "NotOpened");
    await reverts(p.c.write.removeLast(p.as(lender)), "NothingToAssess");
    await reverts(w.viem.deployContract("Faultline", [lender.account.address, token.address, CAP, 1n]), "LenderCannotVerify");
  });
});

describe("a lender with fake suppliers", () => {
  it("cannot add one alone, or slip one in after suppliers agreed to a roster", async () => {
    const p = await five();
    await p.c.write.nominate([s[7].account.address], p.as(lender));
    assert.equal((await p.c.read.roster()).length, 5, "nominating changes nothing");
    await p.assessAll();
    const old = await p.c.read.rosterHash();
    await p.admit(s[6]);
    await p.submit(s[6], only(X), 0n);
    await reverts(p.c.write.assessNext(), "CohortIncomplete");
    await reverts(p.c.write.consent([old], p.as(s[0])), "StaleRoster");
    const e = await p.enc(lender, [{ type: "euint8", value: 20n }]);
    await reverts(p.c.write.drill([e.encryptedValues[0], e.inputProof], p.as(lender)), "AssessmentPending");
    await p.c.write.removeLast(p.as(lender));
    assert.equal(await p.c.read.nextSlot(), 0n);
    assert.equal(await p.c.read.rosterHash(), old, "one holdout does not freeze the pool");
    await p.drill(0);
  });

  it("restarts a half-finished assessment when the newest member is removed", async () => {
    const p = await five();
    await p.assessAll();
    const six = async (ids: bigint[]) => {
      await p.admit(s[5]);
      await p.submit(s[5], ids, T);
      for (let i = 0; i < 5; i++) await p.c.write.consent([await p.c.read.rosterHash()], p.as(s[i]));
    };
    await six(only(X)); // on the crowded dependency
    await p.c.write.assessNext();
    assert.equal(await p.c.read.nextSlot(), 2n);
    await p.c.write.removeLast(p.as(lender));
    const clean = only();
    await six(clean); // same address, now independent: nothing may carry over from the first try
    await p.assessAll();
    await matches(p, [...p.members, { ids: clean, requested: T }], CAP, [0, 20]);
  });

  it("computes nothing below five suppliers", async () => {
    const p = await w.pool();
    for (let i = 0; i < 4; i++) await p.admit(s[i]);
    for (let i = 0; i < 4; i++) await p.submit(s[i], only(X), T);
    await reverts(p.c.write.assessNext(), "CohortTooSmall");
  });

  it("sees zero, not one or two, when a probe finds fewer than three", async () => {
    const p = await w.pool();
    const Z = 4242n;
    const sets = [only(Z), only(), only(), only(), only(Z)]; // member 5 is the lender's plant, guessing Z
    for (let i = 0; i < 5; i++) await p.admit(s[i]);
    for (let i = 0; i < 5; i++) await p.submit(s[i], sets[i], T);
    await p.assessAll();
    const d: any = await p.c.read.drillAt([await p.drill(16)]);
    assert.equal(await p.u64(d.collapsed, lender), 0n);
    assert.equal(await p.u64(d.loss, lender), 0n);
  });

  it("KNOWN GAP: a colluding verifier plus two plants reveals whether one real supplier uses a guess", async () => {
    const p = await w.pool();
    const Z = 4242n;
    const sets = [only(Z), only(), only(), only(Z), only(Z)]; // 4 and 5 are plants
    for (let i = 0; i < 5; i++) await p.admit(s[i]);
    for (let i = 0; i < 5; i++) await p.submit(s[i], sets[i], 0n);
    await p.assessAll();
    const d: any = await p.c.read.drillAt([await p.drill(12)]);
    assert.equal(await p.u64(d.collapsed, lender), 3n, "3 minus 2 plants = 1 real user of Z");
  });

  it("runs out of drills for good, and gets one report per roster", async () => {
    const p = await five({ budget: 2n });
    await p.assessAll();
    await p.drill(0);
    await p.drill(1);
    const e = await p.enc(lender, [{ type: "euint8", value: 2n }]);
    await reverts(p.c.write.drill([e.encryptedValues[0], e.inputProof], p.as(lender)), "DrillBudgetSpent");
    await p.report();
    await reverts(p.c.write.report(p.as(lender)), "AlreadyReported");
  });

  it("rejects ciphertext copied from another supplier", async () => {
    const p = await w.pool();
    for (let i = 0; i < 5; i++) await p.admit(s[i]);
    const e = await p.enc(s[0], [X, 1n, 2n, 3n, T].map((value) => ({ type: "euint64", value })));
    const [a, b, c, d, q] = e.encryptedValues;
    await assert.rejects(p.c.write.submit([[a, b, c, d], q, e.inputProof, await p.c.read.rosterHash()], p.as(s[1])));
  });
});

describe("cost", () => {
  it("fits every transaction of a full pool of eight inside 20M HCU and 5M depth", async () => {
    const p = await w.pool();
    for (let i = 0; i < 8; i++) await p.admit(s[i]);
    for (let i = 0; i < 8; i++) await p.submit(s[i], only(X), T);
    await p.assessAll();
    await p.report();
    await p.drill(31);
    const worst = new Map<string, (typeof w.hcu)[number]>();
    for (const h of w.hcu) if (h.hcu > (worst.get(h.label)?.hcu ?? -1)) worst.set(h.label, h);
    for (const h of [...worst.values()].sort((a, b) => a.label.localeCompare(b.label)))
      console.log(`      ${h.label.padEnd(24)} HCU ${String(h.hcu).padStart(9)} (${((h.hcu / 2e7) * 100).toFixed(1).padStart(4)}%)  depth ${String(h.depth).padStart(8)}  mock gas ${h.gas}`);
    for (const h of w.hcu) assert.ok(h.hcu <= 20_000_000 && h.depth <= 5_000_000, h.label);
  });
});
