// Feasibility gate: can FHE compute set overlap inside the per-transaction limits?
// Run: npx hardhat run scripts/gate.ts
import { network } from "hardhat";

const conn = await network.create("hcuOnly");
const { viem, fhevm } = conn;
const [me] = await viem.getWalletClients();
const pub = await viem.getPublicClient();
const bench = await viem.deployContract("GateBench");
const at = { contractAddress: bench.address, userAddress: me.account.address };

const store = async (who: number, ids: bigint[]) => {
  const e = await fhevm.client.encryptValues({ values: ids.map((value) => ({ type: "euint64" as const, value })), ...at } as any);
  await bench.write.store([BigInt(who), e.encryptedValues as any, e.inputProof]);
};
const run = async (label: string, send: () => Promise<`0x${string}`>, expected: boolean) => {
  try {
    const hash = await send();
    const r = await pub.waitForTransactionReceipt({ hash });
    const h = await fhevm.computeTransactionHCU(hash);
    const clear = await fhevm.helpers.decryptBool({ ebool: await bench.read.result(), ...at } as any);
    console.log(`${label.padEnd(46)} HCU ${String(h.globalHCU).padStart(10)} (${((h.globalHCU / 2e7) * 100).toFixed(1).padStart(5)}%)  depth ${String(h.maxHCUDepth).padStart(8)}  gas ${String(r.gasUsed).padStart(9)}  result ${clear} ${clear === expected ? "ok" : "WRONG"}`);
  } catch (e: any) {
    const m = String(e?.details ?? e?.shortMessage ?? e?.message);
    console.log(`${label.padEnd(46)} REVERT ${(m.match(/HCUTransaction\w+/) ?? [m.slice(0, 160)])[0]}`);
  }
};

for (const K of [3, 4, 5, 8]) {
  // Supplier s holds K unique ids; suppliers 0 and N-1 also share one, so the truth is "overlap".
  for (let s = 0; s < 8; s++) await store(s, Array.from({ length: K }, (_, k) => BigInt(1000 * (s + 1) + k)));
  await run(`hashed ids, 1 pair, K=${K}, disjoint`, () => bench.write.allPairs([0n, 2n]), false);
  await store(1, [...Array.from({ length: K - 1 }, (_, k) => BigInt(2000 + k)), 1000n]);
  await run(`hashed ids, 1 pair, K=${K}, one shared`, () => bench.write.allPairs([0n, 2n]), true);
  for (const N of [3, 4, 5, 6]) await run(`hashed ids, all pairs in one tx, N=${N} K=${K}`, () => bench.write.allPairs([0n, BigInt(N)], { gas: 190_000_000n }), true);
}
for (let s = 0; s < 12; s++) {
  const e = await fhevm.helpers.encryptUint256({ value: (1n << BigInt(20 * s)) | (s === 1 ? 1n : 0n), ...at });
  await bench.write.storeBitmap([BigInt(s), e.externalEuint256, e.inputProof]);
}
for (const N of [2, 5, 6, 8, 12]) await run(`256-bit catalogue bitmap, all pairs, N=${N}`, () => bench.write.allPairsBitmap([0n, BigInt(N)], { gas: 190_000_000n }), true);
