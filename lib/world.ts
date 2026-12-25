// A local chain with a test token and pools on it, for the tests. `peek` reads any encrypted value past
// the access list, which only the mock allows; everything else goes through somebody's own key.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { artifacts, network } from "hardhat";
import { encodeAbiParameters, keccak256, numberToHex, parseAbi, toFunctionSelector, type Hex } from "viem";
import { evidenceHash, newSalt } from "./ids.js";

export const CAP = 200_000_000000n; // 200,000 cUSDC, 6 decimals
export const T = 100_000_000000n;
export const DAY = 86_400;
/** BSC refuses a transaction that asks for more gas than this, so every test transaction has to fit in it. */
export const GAS_CAP = 16_777_216n;

/** Passes when the call fails with exactly this custom error. */
export const reverts = (call: Promise<unknown>, error: string) =>
  assert.rejects(call, (e: any) => {
    const text = String(e.message + (e.details ?? ""));
    const [name] = error.split("(");
    return text.includes(`${name}(`) || text.includes(toFunctionSelector(error.includes("(") ? error : `${name}()`)) || assert.fail(`expected ${name}, got ${text.slice(0, 400)}`);
  });

let uniq = 10_000n;
/** Four slots: the given identifiers, then ones nobody else has. */
export const only = (...ids: bigint[]) => [...ids, ...Array.from({ length: 4 - ids.length }, () => uniq++)];

export async function world(net = "hcuOnly") {
  const conn = await network.create(net);
  const { viem, fhevm, networkHelpers } = conn;
  const [lender, verifier, ...s] = await viem.getWalletClients();
  const pub = await viem.getPublicClient();
  const token: any = await viem.deployContract("MockCUSDC");
  const { buildInfoId } = await artifacts.readArtifact("Faultline");
  const built = JSON.parse(await readFile((await artifacts.getBuildInfoOutputPath(buildInfoId!))!, "utf8"));
  const layout = built.output.contracts["project/contracts/Faultline.sol"].Faultline.storageLayout;
  const place = (fields: any[], label: string) => BigInt((fields.find((x) => x.label === label) ?? assert.fail(`no ${label} in storage`)).slot);
  const memberFields = Object.values<any>(layout.types).find((t) => t.label === "struct Faultline.Member").members;

  const as = (w: any) => ({ account: w.account, gas: GAS_CAP });
  const clear = (h: Hex): Promise<bigint> => (BigInt(h) === 0n ? Promise.resolve(0n) : fhevm.cleartextDb.readUint64({ euint64: h }));
  const hcu: { label: string; hcu: number; depth: number; gas: bigint }[] = [];
  const track = async (label: string, hash: Hex) => {
    const r = await pub.waitForTransactionReceipt({ hash });
    const h = await fhevm.computeTransactionHCU(hash);
    hcu.push({ label, hcu: h.globalHCU, depth: h.maxHCUDepth, gas: r.gasUsed });
    return h;
  };
  // The mock checks a reading permit against the chain's clock and the SDK against the wall clock, and
  // either may be ahead of the other.
  const permit = async () => ({ validity: { startTimestamp: Math.min(await networkHelpers.time.latest(), Math.floor(Date.now() / 1000)) - 60, durationDays: 365 } });
  const readU64 = async (h: any, contract: Hex, w: any): Promise<bigint> =>
    fhevm.helpers.decryptUint64({ euint64: h, contractAddress: contract, userAddress: w.account.address, options: await permit() });
  /** What an account holds, read with its own key. */
  const balance = async (w: any): Promise<bigint> => {
    const h = await token.read.confidentialBalanceOf([w.account.address]);
    return BigInt(h) === 0n ? 0n : readU64(h, token.address, w);
  };

  /** An ordinary token transfer between two people. */
  const give = async (from: any, to: any, value: bigint) => {
    const e: any = await fhevm.client.encryptValues({ values: [{ type: "euint64", value }], contractAddress: token.address, userAddress: from.account.address } as any);
    await token.write.confidentialTransfer([to.account.address, e.encryptedValues[0], e.inputProof], as(from));
  };

  async function pool({ cap = CAP, budget = 3n, at = token }: { cap?: bigint; budget?: bigint; at?: any } = {}) {
    const c: any = await viem.deployContract("Faultline", [verifier.account.address, at.address, cap, budget]);
    const members: any[] = [];
    const size = () => members.length;
    const enc = async (w: any, values: { type: string; value: bigint }[]) =>
      fhevm.client.encryptValues({ values, contractAddress: c.address, userAddress: w.account.address } as any) as any;
    const amount = async (w: any, value: bigint) => {
      const e = await enc(w, [{ type: "euint64", value }]);
      return [e.encryptedValues[0], e.inputProof] as const;
    };
    const stored = async (slot: bigint) => (await pub.getStorageAt({ address: c.address, slot: numberToHex(slot) })) as Hex;
    const u64 = (h: any, w: any) => readU64(h, c.address, w);

    const api = {
      c, as, enc, amount, u64, members,
      bool: async (h: any, w: any): Promise<boolean> =>
        fhevm.helpers.decryptBool({ ebool: h, contractAddress: c.address, userAddress: w.account.address, options: await permit() }),

      // ---- joining
      async admit(w: any) {
        await c.write.nominate([w.account.address], as(lender));
        await c.write.admit([w.account.address], as(verifier));
        members.push(w);
      },
      async submit(w: any, ids: bigint[], requested: bigint) {
        const e = await enc(w, [...ids, requested].map((value) => ({ type: "euint64", value })));
        const [a, b, d, f, q] = e.encryptedValues;
        await track("submit", await c.write.submit([[a, b, d, f], q, e.inputProof, await c.read.rosterHash()], as(w)));
      },
      /** The supplier opens its slots and the verifier records salted evidence. */
      async verify(w: any, names: string[] = []) {
        await track("openToVerifier", await c.write.openToVerifier(as(w)));
        const evidence = evidenceHash({ chainId: 31337, pool: c.address, supplier: w.account.address, salt: newSalt(), names });
        await track("attest", await c.write.attest([w.account.address, evidence], as(verifier)));
      },
      /** Everyone who has not yet agreed to the present member list does so. */
      async agree() {
        const hash = await c.read.rosterHash();
        for (const w of members) if (!(await c.read.memberStatus([w.account.address]))[1]) await c.write.consent([hash], as(w));
      },
      async assess(who: any = lender) {
        for (let i; (i = Number(await c.read.assessed())) < size(); ) await track(`assessNext, member ${i + 1}`, await c.write.assessNext(as(who)));
      },
      /** Brings in these suppliers, all the way to an advance. */
      async join(list: { ids: bigint[]; requested: bigint }[]) {
        const fresh = list.map((_, i) => s[size() + i]);
        for (const w of fresh) await api.admit(w);
        for (const [i, w] of fresh.entries()) await api.submit(w, list[i].ids, list[i].requested);
        for (const w of fresh) await api.verify(w);
        await api.agree();
        await api.assess();
      },

      // ---- what the lender learns
      async drill(target: number) {
        const e = await enc(lender, [{ type: "euint8", value: BigInt(target) }]);
        await track(`drill, ${size()} members`, await c.write.drill([e.encryptedValues[0], e.inputProof], as(lender)));
        const id = (await c.read.drillCount()) - 1n;
        const d = await c.read.drillAt([id]);
        return { id, collapsed: await u64(d.collapsed, lender), loss: await u64(d.loss, lender) };
      },
      async report() {
        await track(`report, ${size()} members`, await c.write.report(as(lender)));
        const r = await c.read.reportAt([(await c.read.reportCount()) - 1n]);
        return { lent: await u64(r.lent, lender), peakLoss: await u64(r.peakLoss, lender), peakCount: await u64(r.peakCount, lender) };
      },
      /** The lender measures its free money with nothing but its own key: it withdraws falling powers of two,
       *  adds up what arrives and puts it back. This is the attack from the audit. */
      async measure(bits = 40) {
        const before = await balance(lender);
        for (let b = bits - 1; b >= 0; b--) await api.withdraw(1n << BigInt(b));
        const got = (await balance(lender)) - before;
        await c.write.fund(await amount(lender, got), as(lender));
        return got;
      },

      // ---- money
      async fund(value: bigint) {
        await token.write.mint([lender.account.address, value]);
        await token.write.setOperator([c.address, 2 ** 47], as(lender));
        await track("fund", await c.write.fund(await amount(lender, value), as(lender)));
      },
      withdraw: async (value: bigint) => track("withdraw", await c.write.withdraw(await amount(lender, value), as(lender))),
      settle: async (who: any = s[9]) => track("settle", await c.write.settle(as(who))),
      claim: async (w: any) => track("claim", await c.write.claim(as(w))),
      async repay(w: any, value: bigint) {
        await token.write.setOperator([c.address, 2 ** 47], as(w));
        await track("repay", await c.write.repay(await amount(w, value), as(w)));
      },
      release: async (who: any = s[9]) => track("releaseRepayments", await c.write.releaseRepayments(as(who))),
      lapse: async (w: any) => track("lapse", await c.write.lapse([w.account.address], as(lender))),
      /** A supplier's own figures, read with its own key. */
      async mine(w: any) {
        const a = [w.account.address];
        const [advance, due, owed, drawn] = await Promise.all([c.read.advanceHandle(a), c.read.dueHandle(a), c.read.owedHandle(a), c.read.drawnHandle(a)]);
        return { advance: await u64(advance, w), due: await u64(due, w), owed: await u64(owed, w), drawn: await u64(drawn, w) };
      },

      // ---- past the access list
      /** The stored handle of a private value of the pool, or of one member. */
      handle: (label: string) => stored(place(layout.storage, label)),
      memberHandle: (w: any, label: string) =>
        stored(BigInt(keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [w.account.address, place(layout.storage, "_m")]))) + place(memberFields, label)),
      peek: async (label: string) => clear(await api.handle(label)),
      peekMember: async (w: any, label: string) => clear(await api.memberHandle(w, label)),
      /** All money at once. Fails if the pool's books do not add up. */
      async books() {
        const rows = await Promise.all(members.map(async (w) => {
          const [advance, due, owed, drawn, weight] = await Promise.all(["advance", "due", "owed", "drawn", "weight"].map((l) => api.peekMember(w, l)));
          assert.equal(advance, due + owed + drawn, "advance = due + owed + drawn");
          return { advance, due, owed, drawn, seen: weight & ((1n << 56n) - 1n) };
        }));
        const [free, incoming] = await Promise.all([api.peek("_free"), api.peek("_incoming")]);
        const holds = await clear(await at.read.confidentialBalanceOf([c.address]));
        const promised = free + incoming + rows.reduce((a, r) => a + r.owed, 0n);
        assert.ok(promised <= holds, `the pool promises ${promised} and holds ${holds}`);
        return { rows, free, incoming, holds };
      },
    };
    return api;
  }

  const acl = (await fhevm.getCoprocessorConfig((await pool()).c.address)).ACLAddress;
  const aclAbi = parseAbi(["function persistAllowed(bytes32, address) view returns (bool)", "function isAllowedForDecryption(bytes32) view returns (bool)"]);
  return {
    conn, viem, fhevm, pub, token, lender, verifier, s, pool, hcu, track, balance, give, clear,
    /** Time passes and a block is made. */
    wait: (seconds: number) => networkHelpers.time.increase(seconds),
    now: () => networkHelpers.time.latest(),
    nextBlockAt: (time: bigint) => networkHelpers.time.setNextBlockTimestamp(time),
    /** For a test that moves the clock: puts the chain back afterwards. A reading permit lasts a year at most. */
    rewind: (test: () => Promise<void>) => async () => {
      const before = await networkHelpers.takeSnapshot();
      try { await test(); } finally { await before.restore(); }
    },
    /** Whether the access list lets an account use a stored value from now on. */
    allowed: (h: Hex, who: Hex) => pub.readContract({ address: acl as Hex, abi: aclAbi, functionName: "persistAllowed", args: [h, who] }),
    isPublic: (h: Hex) => pub.readContract({ address: acl as Hex, abi: aclAbi, functionName: "isAllowedForDecryption", args: [h] }),
  };
}
export type Pool = Awaited<ReturnType<Awaited<ReturnType<typeof world>>["pool"]>>;
