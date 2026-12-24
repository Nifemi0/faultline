// Is Zama's BSC testnet computing? Adds two encrypted numbers and reads the answer back.
// DEMO_MNEMONIC=... npm run probe          PROBE=0x... READ=1 only reads the last answers again
import { readFileSync } from "node:fs";
import { createWalletClient, http, type Hex } from "viem";
import { connect } from "../web/chain";

const rpc = "https://bsc-testnet.bnbchain.org";
const art = JSON.parse(readFileSync(new URL("../artifacts/contracts/bench/Probe.sol/Probe.json", import.meta.url), "utf8"));
const c = await connect({ chainId: 97, rpc, mnemonic: process.env.DEMO_MNEMONIC });
const me = c.lender;
const w = createWalletClient({ account: me, chain: c.pub.chain, transport: http(rpc) });
const settled = () => new Promise((r) => setTimeout(r, 2500)); // slower machines behind the public address catch up
let at = process.env.PROBE as Hex;
if (!at) {
  at = (await c.pub.waitForTransactionReceipt({ hash: await w.deployContract({ abi: art.abi, bytecode: art.bytecode } as any) })).contractAddress as Hex;
  await settled();
}
c.use(at);
console.log(`probe ${at}`);
if (!process.env.READ) {
  const e = await c.encrypt(me, [{ type: "euint64", value: 17n }, { type: "euint64", value: 25n }]);
  const hash = await w.writeContract({ address: at, abi: art.abi, functionName: "run", args: [e.encryptedValues[0], e.encryptedValues[1], e.inputProof], gas: 1_500_000n } as any);
  console.log(`run ${hash} ${(await c.pub.waitForTransactionReceipt({ hash })).status}`);
  await settled();
}
const handles = (await c.pub.readContract({ address: at, abi: art.abi, functionName: "results", args: [me.address] })) as Hex[];
const answers = ["17 + 25", "17 if equal, else 0", "the constant 7"];
const waiting = new Set(answers);
const read = answers.map((name, i) => c.decryptOnce(me, [handles[i]]).then((v: unknown[]) => { console.log(`${name} = ${v[0]}`); waiting.delete(name); }, (x: Error) => console.log(`${name}: ${x.message.split("\n")[0]}`)));
await Promise.race([Promise.all(read), new Promise((r) => setTimeout(r, 40_000))]);
console.log(waiting.size ? `NOT COMPUTING: no answer for ${[...waiting].join(", ")}` : "COMPUTING");
process.exit(waiting.size ? 1 : 0);
