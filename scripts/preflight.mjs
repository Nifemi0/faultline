// Read-only check of Zama on BSC testnet. Sends no transactions and needs no key.
// Compares the live limits with what a full pool needs, and asks the relayer for its encryption key the
// way the SDK does. It cannot tell whether the network is computing: `npm run probe` can.
import { createPublicClient, http, parseAbi } from "viem";
import { bscTestnet as zama } from "@fhevm/sdk/chains";

const rpc = process.env.BSC_TESTNET_RPC ?? "https://bsc-testnet.bnbchain.org";
const EXECUTOR = "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08";
const pub = createPublicClient({ transport: http(rpc) });
const abi = parseAbi(["function getHCULimitAddress() view returns (address)", "function getMaxHCUPerTx() view returns (uint48)", "function getMaxHCUDepthPerTx() view returns (uint48)", "function getGlobalHCUCapPerBlock() view returns (uint48)", "function isAllowlistActivated() view returns (bool)", "function getVersion() view returns (string)"]);
let bad = 0;
const check = async (name, f, ok = () => true) => {
  try { const v = await f(); const good = ok(v); if (!good) bad++; console.log(`${good ? "ok  " : "FAIL"} ${name}: ${v}`); return v; }
  catch (e) { bad++; console.log(`FAIL ${name}: ${e.shortMessage ?? e.message}`); }
};
await check("chain id", () => pub.getChainId(), (v) => v === 97);
for (const [n, a] of Object.entries({ executor: EXECUTOR, cUSDCMock: "0xbD875FBC6048461f703691793049Da082CeF9e78", ...Object.fromEntries(Object.entries(zama.fhevm.contracts).map(([k, v]) => [k, v.address])) }))
  await check(`code at ${n} ${a}`, async () => ((await pub.getCode({ address: a }))?.length ?? 2) / 2 - 1, (v) => v > 0);
const limit = await check("HCULimit address", () => pub.readContract({ address: EXECUTOR, abi, functionName: "getHCULimitAddress" }));
if (limit) {
  const get = (functionName) => () => pub.readContract({ address: limit, abi, functionName });
  await check("HCU per transaction (we need 13.7M)", get("getMaxHCUPerTx"), (v) => v >= 13_700_000);
  await check("HCU depth per transaction (we need 3.4M)", get("getMaxHCUDepthPerTx"), (v) => v >= 3_400_000);
  await check("HCU per block, shared by everyone (we need 13.7M)", get("getGlobalHCUCapPerBlock"), (v) => v >= 13_700_000);
  await check("allowlist switched on", get("isAllowlistActivated"), (v) => v === false);
}
let key;
await check(`relayer ${zama.fhevm.relayerUrl}/v2/keyurl`, async () => {
  const r = await fetch(`${zama.fhevm.relayerUrl}/v2/keyurl`);
  if (r.ok) key = (await r.json()).response?.fheKeyInfo?.[0]?.fhePublicKey?.urls?.[0];
  return `${r.status}, ${key ? "names a public key" : "NO PUBLIC KEY"}`;
}, () => Boolean(key));
if (key) await check(`public key at ${new URL(key).host}`, async () => (await fetch(key, { method: "HEAD" })).status, (v) => v === 200);
process.exit(bad ? 1 : 0);
