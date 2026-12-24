import { network } from "hardhat";
import { evidenceHash, newSalt } from "../lib/ids.js";

export const CAP = 200_000_000000n; // 200,000 cUSDC, 6 decimals
export const T = 100_000_000000n;

export async function world(net = "hcuOnly") {
  const conn = await network.create(net);
  const { viem, fhevm } = conn;
  const [lender, verifier, ...rest] = await viem.getWalletClients();
  const pub = await viem.getPublicClient();
  const token = await viem.deployContract("MockCUSDC");
  const hcu: { label: string; hcu: number; depth: number; gas: bigint }[] = [];
  const track = async (label: string, hash: `0x${string}`) => {
    const r = await pub.waitForTransactionReceipt({ hash });
    const h = await fhevm.computeTransactionHCU(hash);
    hcu.push({ label, hcu: h.globalHCU, depth: h.maxHCUDepth, gas: r.gasUsed });
    return h;
  };

  async function pool({ cap = CAP, budget = 3n }: { cap?: bigint; budget?: bigint } = {}) {
    const c: any = await viem.deployContract("Faultline", [verifier.account.address, token.address, cap, budget]);
    const as = (w: any) => ({ account: w.account });
    const enc = async (w: any, values: { type: string; value: bigint }[]) =>
      fhevm.client.encryptValues({ values, contractAddress: c.address, userAddress: w.account.address } as any) as any;
    const api = {
      c,
      as,
      enc,
      async admit(w: any) {
        await c.write.nominate([w.account.address], as(lender));
        await c.write.admit([w.account.address], as(verifier));
      },
      async submit(w: any, ids: bigint[], requested: bigint) {
        const e = await enc(w, [...ids.map((value) => ({ type: "euint64", value })), { type: "euint64", value: requested }]);
        const [a, b, d, f, q] = e.encryptedValues;
        await track("submit", await c.write.submit([[a, b, d, f], q, e.inputProof, await c.read.rosterHash()], as(w)));
      },
      /** Opens the supplier's slots to the verifier, who records salted evidence. */
      async verify(w: any, names: string[] = []) {
        await track("openToVerifier", await c.write.openToVerifier(as(w)));
        const evidence = evidenceHash({ chainId: 31337, pool: c.address, supplier: w.account.address, salt: newSalt(), names });
        await track("attest", await c.write.attest([w.account.address, evidence], as(verifier)));
      },
      async assessAll(who = lender) {
        const n = (await c.read.roster()).length;
        for (let i; (i = Number(await c.read.assessed())) < n; ) await track(`assessNext, member ${i + 1}`, await c.write.assessNext(as(who)));
      },
      async drill(target: number) {
        const e = await enc(lender, [{ type: "euint8", value: BigInt(target) }]);
        await track(`drill, ${(await c.read.roster()).length} members`, await c.write.drill([e.encryptedValues[0], e.inputProof], as(lender)));
        return (await c.read.drillCount()) - 1n;
      },
      async report() {
        await track(`report, ${(await c.read.roster()).length} members`, await c.write.report(as(lender)));
        const r: any = await c.read.reportAt([(await c.read.reportCount()) - 1n]);
        return { lent: await api.u64(r.lent, lender), peakLoss: await api.u64(r.peakLoss, lender), peakCount: await api.u64(r.peakCount, lender) };
      },
      u64: (h: any, w: any) =>
        fhevm.helpers.decryptUint64({ euint64: h, contractAddress: c.address, userAddress: w.account.address }) as Promise<bigint>,
      bool: (h: any, w: any) =>
        fhevm.helpers.decryptBool({ ebool: h, contractAddress: c.address, userAddress: w.account.address }) as Promise<boolean>,
      async fund(amount: bigint) {
        await token.write.mint([lender.account.address, amount]);
        await token.write.setOperator([c.address, 2 ** 47], as(lender));
        const e = await enc(lender, [{ type: "euint64", value: amount }]);
        await track("fund", await c.write.fund([e.encryptedValues[0], e.inputProof], as(lender)));
      },
      async balance(w: any) {
        const h = await token.read.confidentialBalanceOf([w.account.address]);
        if (BigInt(h as any) === 0n) return 0n;
        return fhevm.helpers.decryptUint64({ euint64: h as any, contractAddress: token.address, userAddress: w.account.address }) as Promise<bigint>;
      },
    };
    return api;
  }
  return { conn, viem, fhevm, pub, token, lender, verifier, s: rest, pool, hcu, track };
}
