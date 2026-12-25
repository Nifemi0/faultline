// The pool step by step: who may do what, in which order, and what it refuses.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { artifacts } from "hardhat";
import { zeroAddress, zeroHash } from "viem";
import { reference } from "../lib/reference.js";
import { rosterHashOf } from "../lib/ids.js";
import { CAP, T, only, reverts, world, type Pool } from "../lib/world.js";

const w = await world();
const { s, lender, verifier, token } = w;
const [X, Y] = [777n, 888n];
const HASH = `0x${"11".repeat(32)}`;
const at = (x: any) => x.account.address;

/** Five suppliers, three of them (1, 3, 5) on X, sealed but not yet checked by the verifier. */
async function sealed(opts = {}) {
  const p = await w.pool(opts);
  const list = [only(X), only(Y), only(X, Y), only(), only(X)].map((ids) => ({ ids, requested: T }));
  for (let i = 0; i < 5; i++) await p.admit(s[i]);
  for (let i = 0; i < 5; i++) await p.submit(s[i], list[i].ids, T);
  return { ...p, list };
}
async function verified(opts = {}) {
  const p = await sealed(opts);
  for (let i = 0; i < 5; i++) await p.verify(s[i]);
  return p;
}
async function assessed(opts = {}) {
  const p = await verified(opts);
  await p.assess();
  return p;
}
const slot = async (p: Pool, n: bigint) => { const e = await p.enc(lender, [{ type: "euint8", value: n }]); return [e.encryptedValues[0], e.inputProof]; };

describe("the demo, end to end", () => {
  it("fails a hidden dependency, three fall, an independent supplier joins, money goes out and comes back", async () => {
    const p = await w.pool();
    const m = reference(CAP);
    const list = [only(X), only(Y), only(X, Y), only(), only(X), only()].map((ids) => ({ ids, requested: T }));
    const check = async (target: number) => {
      const [got, want] = [await p.drill(target), m.drill(target)];
      assert.deepEqual([got.collapsed, got.loss], [want.collapsed, want.loss]);
      return got;
    };
    await p.join(list.slice(0, 5));
    list.slice(0, 5).forEach(m.join);
    assert.deepEqual(await Promise.all(s.slice(0, 5).map(async (x) => (await p.mine(x)).advance)), [T, T, T, T, 0n], "the third supplier on X would break the covenant");
    assert.deepEqual(await p.report(), m.report());
    assert.deepEqual(await check(0), { id: 0n, collapsed: 3n, loss: 2n * T });

    await p.join([list[5]]);
    m.join(list[5]);
    assert.deepEqual(await p.report(), m.report());
    assert.deepEqual(await check(0), { id: 1n, collapsed: 3n, loss: 2n * T });

    await p.fund(10n * T);
    await p.settle();
    for (let i = 0; i < 6; i++) await p.claim(s[i]);
    assert.deepEqual(await Promise.all(s.slice(0, 6).map(w.balance)), [T, T, T, T, 0n, T]);
    for (const i of [0, 1, 5]) await p.repay(s[i], T / 4n);
    await p.release();
    assert.deepEqual(await p.mine(s[5]), { advance: (3n * T) / 4n, due: 0n, owed: 0n, drawn: (3n * T) / 4n });
    const before = await w.balance(lender);
    await p.withdraw(5n * T + (3n * T) / 4n);
    assert.equal((await w.balance(lender)) - before, 5n * T + (3n * T) / 4n, "what was not lent, and the three repayments");
    assert.equal((await p.books()).free, 0n);
  });
});

describe("who may do what", () => {
  /** Every function that changes something, with arguments that reach its access check. */
  const calls = async (p: Pool, who: any): Promise<Record<string, [string[], unknown[]]>> => {
    const money = await p.amount(who, 1n);
    const e = await p.enc(who, [1n, 2n, 3n, 4n, 5n].map((value) => ({ type: "euint64", value })));
    const [a, b, c, d, q] = e.encryptedValues;
    const eight = await p.enc(who, [{ type: "euint8", value: 0n }]);
    const hash = await p.c.read.rosterHash();
    return {
      nominate: [["lender"], [at(s[9])]],
      withdrawNomination: [["lender"], [at(s[9])]],
      drill: [["lender"], [eight.encryptedValues[0], eight.inputProof]],
      report: [["lender"], []],
      fund: [["lender"], money as any],
      withdraw: [["lender"], money as any],
      lapse: [["lender"], [at(s[0])]],
      admit: [["verifier"], [at(s[9])]],
      attest: [["verifier"], [at(s[0]), HASH]],
      remove: [["lender", "verifier"], [at(s[0])]],
      removeLast: [["lender", "verifier"], []],
      consent: [["member"], [hash]],
      submit: [["member"], [[a, b, c, d], q, e.inputProof, hash]],
      openToVerifier: [["member"], []],
      claim: [["member"], []],
      repay: [["member"], money as any],
      assessNext: [["lender", "verifier", "member", "stranger"], []],
      settle: [["lender", "verifier", "member", "stranger"], []],
      releaseRepayments: [["lender", "verifier", "member", "stranger"], []],
    };
  };
  const refusal: Record<string, string> = { lender: "NotLender", verifier: "NotVerifier", member: "NotMember" };

  it("lets each function be called by its own role and refuses everybody else", async () => {
    const p = await assessed();
    const { abi } = await artifacts.readArtifact("Faultline");
    const changing = abi.filter((x: any) => x.type === "function" && x.stateMutability !== "view").map((x: any) => x.name).sort();
    let refused = 0;
    for (const [role, who] of Object.entries({ lender, verifier, member: s[0], stranger: s[10] })) {
      const table = await calls(p, who);
      assert.deepEqual(Object.keys(table).sort(), changing, "a function is missing from this table");
      for (const [fn, [allowed, args]] of Object.entries(table)) {
        if (allowed.includes(role)) continue;
        await reverts(p.c.write[fn](args, p.as(who)), refusal[allowed[0]]);
        refused++;
      }
    }
    assert.equal(refused, 46);
  });

  it("checks the terms at deployment", async () => {
    const deploy = (v: any, cap: bigint, budget: bigint) => w.viem.deployContract("Faultline", [v, token.address, cap, budget]);
    await reverts(deploy(at(lender), CAP, 1n), "LenderCannotVerify");
    await reverts(deploy(zeroAddress, CAP, 1n), "LenderCannotVerify");
    for (const cap of [0n, 1n, 2n ** 52n + 1n]) await reverts(deploy(at(verifier), cap, 1n), "BadCap");
    await reverts(deploy(at(verifier), CAP, 4n), "BadDrillBudget");
    for (const [cap, budget] of [[2n, 0n], [2n ** 52n, 3n]]) {
      const c: any = await deploy(at(verifier), cap, budget);
      assert.deepEqual([await c.read.cap(), await c.read.drillsLeft(), await c.read.lender(), await c.read.verifier(), await c.read.token()].map(String).map((x) => x.toLowerCase()), [cap, budget, at(lender), at(verifier), token.address].map((x) => String(x).toLowerCase()));
    }
  });
});

describe("the member list", () => {
  it("needs the lender to nominate and the verifier to admit", async () => {
    const p = await w.pool();
    for (const x of [lender, verifier]) await reverts(p.c.write.nominate([at(x)]), "LenderCannotVerify");
    await reverts(p.c.write.admit([at(s[0])], p.as(verifier)), "NotNominated");
    await p.c.write.nominate([at(s[0])]);
    assert.equal((await p.c.read.roster()).length, 0, "a nomination alone changes nothing");
    await p.c.write.withdrawNomination([at(s[0])]);
    await reverts(p.c.write.admit([at(s[0])], p.as(verifier)), "NotNominated");
    await reverts(p.c.write.withdrawNomination([at(s[0])]), "NotNominated");
    await p.admit(s[0]);
    await reverts(p.c.write.withdrawNomination([at(s[0])]), "AlreadyMember");
    await reverts(p.c.write.admit([at(s[0])], p.as(verifier)), "AlreadyMember");
  });

  it("stops at eight", async () => {
    const p = await w.pool();
    for (let i = 0; i < 8; i++) await p.admit(s[i]);
    await p.c.write.nominate([at(s[8])]);
    await reverts(p.c.write.admit([at(s[8])], p.as(verifier)), "RosterFull");
  });

  it("has a hash that a supplier can work out from the names it was shown", async () => {
    const p = await w.pool();
    const hash = (n: number) => rosterHashOf({ chainId: 31337, pool: p.c.address, members: s.slice(0, n).map(at) });
    for (let i = 0; i < 3; i++) {
      assert.equal(await p.c.read.rosterHash(), hash(i));
      await p.admit(s[i]);
    }
    await reverts(p.c.write.consent([hash(2)], p.as(s[0])), "StaleRoster"); // somebody was slipped in
    await p.c.write.consent([hash(3)], p.as(s[0]));
    assert.notEqual(hash(3), rosterHashOf({ chainId: 31337, pool: p.c.address, members: [s[1], s[0], s[2]].map(at) }), "the order counts");
  });

  it("cannot grow without everyone's agreement, and one holdout cannot freeze it", async () => {
    const p = await assessed();
    const old = await p.c.read.rosterHash();
    await p.admit(s[5]);
    await p.submit(s[5], only(X), 0n);
    await p.verify(s[5]);
    for (const i of [0, 1, 2, 4]) await p.c.write.consent([await p.c.read.rosterHash()], p.as(s[i])); // supplier 4 holds out
    await reverts(p.c.write.assessNext(), `CohortIncomplete(address)`);
    await reverts(p.c.write.drill(await slot(p, 20n)), "AssessmentPending");
    await reverts(p.c.write.report(), "AssessmentPending");
    await reverts(p.c.write.settle(), "AssessmentPending");
    await p.c.write.removeLast();
    assert.equal(await p.c.read.rosterHash(), old);
    p.members.pop();
    await p.agree();
    await p.drill(0);
  });

  it("lets go of any member that has not been assessed, and the rest need not start over", async () => {
    const p = await verified();
    await p.c.write.remove([at(s[1])], p.as(verifier)); // its documents did not check out
    assert.deepEqual((await p.c.read.roster()).map((x: string) => x.toLowerCase()), [0, 2, 3, 4].map((i) => at(s[i])));
    assert.deepEqual(await p.c.read.memberStatus([at(s[1])]), [false, false, false, false, false, false]);
    await reverts(p.c.write.admit([at(s[1])], p.as(verifier)), "NotNominated"); // the nomination went with it
    await reverts(p.c.write.remove([at(s[1])]), "NotMember");
    await reverts(p.c.write.assessNext(), "CohortTooSmall");
    p.members.splice(1, 1);

    await p.admit(s[5]);
    await p.submit(s[5], only(X), T);
    await p.verify(s[5]);
    await p.agree(); // agreeing is all that the four who stayed have to do
    await p.assess();
    const m = reference(CAP);
    for (const ids of [p.list[0].ids, p.list[2].ids, p.list[3].ids, p.list[4].ids, only(X)]) m.join({ ids, requested: T });
    const got = await Promise.all(p.members.map(async (x) => (await p.mine(x)).advance));
    assert.deepEqual(got, m.members.map((x) => x.advance));
    for (const x of p.members) await reverts(p.c.write.remove([at(x)]), "AlreadyAssessed");
    await reverts(p.c.write.removeLast(), "AlreadyAssessed");
    await reverts((await w.pool()).c.write.removeLast(), "NotMember");
  });

  it("starts a half-finished assessment again when somebody is removed", async () => {
    const p = await assessed();
    const six = async (ids: bigint[]) => { await p.admit(s[5]); await p.submit(s[5], ids, T); await p.verify(s[5]); await p.agree(); };
    await six(only(X)); // on the crowded dependency
    await p.c.write.assessNext();
    assert.equal(await p.c.read.nextSlot(), 2n);
    await p.c.write.removeLast();
    p.members.pop();
    const clean = only();
    await six(clean); // the same address, now independent: nothing may carry over from the first try
    assert.equal(await p.c.read.nextSlot(), 0n);
    await p.assess();
    assert.equal((await p.mine(s[5])).advance, T);
    assert.deepEqual(await p.drill(20), { id: 0n, collapsed: 0n, loss: 0n });
    await reverts(p.c.write.assessNext(), "NothingToAssess");
  });
});

describe("sealing and evidence", () => {
  const submit = async (p: Pool, x: any, hash?: string) => {
    const e = await p.enc(x, [1n, 2n, 3n, 4n, T].map((value) => ({ type: "euint64", value })));
    const [a, b, c, d, q] = e.encryptedValues;
    return p.c.write.submit([[a, b, c, d], q, e.inputProof, hash ?? (await p.c.read.rosterHash())], p.as(x));
  };

  it("takes one submission per member, for the list the member has seen", async () => {
    const p = await verified();
    await reverts(submit(p, s[0]), "AlreadySubmitted");
    await p.assess();
    await reverts(submit(p, s[0]), "AlreadySubmitted"); // nothing can be swapped after the fact
    await p.admit(s[5]);
    await reverts(submit(p, s[5], HASH), "StaleRoster");
    await submit(p, s[5]);
  });

  it("rejects ciphertext copied from another supplier, with its proof or with none", async () => {
    const p = await w.pool();
    for (let i = 0; i < 5; i++) await p.admit(s[i]);
    const e = await p.enc(s[0], [X, 1n, 2n, 3n, T].map((value) => ({ type: "euint64", value })));
    const [a, b, c, d, q] = e.encryptedValues;
    const hash = await p.c.read.rosterHash();
    await assert.rejects(p.c.write.submit([[a, b, c, d], q, e.inputProof, hash], p.as(s[1])));
    await p.c.write.submit([[a, b, c, d], q, e.inputProof, hash], p.as(s[0]));
    const h = await p.c.read.idHandles([at(s[0])]);
    await assert.rejects(p.c.write.submit([h, h[0], "0x", hash], p.as(s[1])));
  });

  it("assesses nobody before the verifier has checked everybody", async () => {
    const p = await w.pool();
    for (let i = 0; i < 5; i++) await p.admit(s[i]);
    const attest = (i: number, hash: string = HASH) => p.c.write.attest([at(s[i]), hash], p.as(verifier));
    const blocked = async (error: string, who: any) =>
      assert.rejects(p.c.write.assessNext(), (e: any) => e.message.includes(error) && e.message.toLowerCase().includes(at(who)));

    // The error names the first member that is not ready, and what is missing.
    await p.submit(s[0], only(X), T);
    await blocked("EvidenceMissing", s[0]);
    await reverts(attest(0), "NotOpened");
    await p.c.write.openToVerifier(p.as(s[0]));
    await blocked("EvidenceMissing", s[0]);
    await reverts(attest(0, zeroHash), "EmptyEvidence");
    await attest(0);
    await blocked("CohortIncomplete", s[1]);
    await reverts(p.c.write.openToVerifier(p.as(s[1])), "NotSubmitted");
    for (const i of [1, 2, 3, 4]) await p.submit(s[i], only(X), T);
    for (const i of [1, 2, 3, 4]) await p.c.write.openToVerifier(p.as(s[i]));
    for (const i of [1, 2, 4]) await attest(i);
    await blocked("EvidenceMissing", s[3]);
    await attest(3);
    await attest(3, `0x${"22".repeat(32)}`); // a correction is possible until the assessment
    await p.assess(s[10]); // anyone can push it along
    for (let i = 0; i < 5; i++) await reverts(attest(i), "AlreadyAssessed");
    await reverts(attest(6), "NotOpened");
  });

  it("asks a newcomer for evidence too", async () => {
    const p = await assessed();
    await p.admit(s[5]);
    await p.submit(s[5], only(X), T);
    await p.agree();
    await reverts(p.c.write.assessNext(), "EvidenceMissing(address)");
    await p.verify(s[5]);
    await p.assess();
  });
});

describe("drills and reports", () => {
  it("say nothing about fewer than five suppliers", async () => {
    const p = await w.pool();
    for (const call of ["report", "settle"]) await reverts(p.c.write[call](), "CohortTooSmall");
    await reverts(p.c.write.drill(await slot(p, 0n)), "CohortTooSmall");
    for (let i = 0; i < 4; i++) await p.admit(s[i]);
    for (let i = 0; i < 4; i++) await p.submit(s[i], only(X), T);
    for (let i = 0; i < 4; i++) await p.verify(s[i]);
    await reverts(p.c.write.assessNext(), "CohortTooSmall");
  });

  it("read zero, not one or two, when fewer than three share the dependency", async () => {
    const p = await assessed();
    assert.deepEqual(await p.drill(4), { id: 0n, collapsed: 0n, loss: 0n }); // Y, behind suppliers 2 and 3
    assert.deepEqual(await p.drill(12), { id: 1n, collapsed: 0n, loss: 0n }); // behind supplier 4 alone
    assert.deepEqual(await p.drill(0), { id: 2n, collapsed: 3n, loss: 2n * T });
  });

  it("find nothing behind a slot number that no member has", async () => {
    const p = await assessed();
    for (const n of [20, 255]) { const d = await p.drill(n); assert.deepEqual([d.collapsed, d.loss], [0n, 0n]); }
  });

  it("run out for good, and come once per member list for reports", async () => {
    const p = await assessed({ budget: 2n });
    for (const n of [0, 1]) await p.drill(n);
    await reverts(p.c.write.drill(await slot(p, 2n)), "DrillBudgetSpent");
    await p.report();
    await reverts(p.c.write.report(), "AlreadyReported");
    await p.admit(s[5]); // adding somebody and taking them away again earns no second report
    await reverts(p.c.write.report(), "AssessmentPending");
    await p.c.write.removeLast();
    p.members.pop();
    await reverts(p.c.write.report(), "AlreadyReported");
    await p.join([{ ids: only(), requested: T }]);
    assert.equal((await p.report()).lent, 5n * T);
    await reverts(p.c.write.drill(await slot(p, 2n)), "DrillBudgetSpent");
  });
});

describe("the covenant", () => {
  it("allows exactly the cap and not one unit more", async () => {
    const p = await w.pool();
    const half = CAP / 2n;
    const advances = () => Promise.all(p.members.map(async (x) => (await p.mine(x)).advance));
    await p.join([[X, half], [X, half], [X, 1n], [Y, half], [Y, half - 1n]].map(([id, requested]) => ({ ids: only(id), requested })));
    assert.deepEqual(await advances(), [half, half, 0n, half, half - 1n]);
    await p.join([Y, Y, Y].map((id) => ({ ids: only(id), requested: 1n })));
    assert.deepEqual((await advances()).slice(5), [1n, 0n, 0n], "one unit was left, and only one");
  });

  it("treats a request above half the cap as zero", async () => {
    const p = await w.pool({ cap: CAP + 1n }); // odd, so that rounding would show
    await p.join([CAP / 2n, CAP / 2n + 1n, 2n ** 64n - 1n, 2n ** 56n, 0n].map((requested) => ({ ids: only(), requested })));
    assert.deepEqual(await Promise.all(p.members.map(async (x) => (await p.mine(x)).advance)), [CAP / 2n, 0n, 0n, 0n, 0n]);
  });

  it("counts a supplier once, however often it names the same thing", async () => {
    const p = await w.pool();
    await p.join([[5n, 5n, 5n, 5n], [5n, 5n, 5n, 5n], only(), only(), only()].map((ids) => ({ ids, requested: T / 2n })));
    assert.deepEqual(await p.drill(0), { id: 0n, collapsed: 0n, loss: 0n });
    assert.deepEqual(await p.report(), { lent: (5n * T) / 2n, peakLoss: 0n, peakCount: 0n });
  });
});
