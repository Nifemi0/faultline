// Sends gas money from demo account 0 to accounts 1-8. Testnet or local chain only.
// Usage: node scripts/fund-demo.mjs path/to/deployment.json 0.02
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, defineChain, http, parseEther } from "viem";
import { mnemonicToAccount } from "viem/accounts";
const [file, amount] = process.argv.slice(2);
const d = JSON.parse(readFileSync(file, "utf8"));
if (![97, 31337].includes(d.chainId)) throw new Error("testnet or local only");
const chain = defineChain({ id: d.chainId, name: "demo", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: { default: { http: [d.rpc] } } });
const pub = createPublicClient({ chain, transport: http(d.rpc) });
if ((await pub.getChainId()) !== d.chainId) throw new Error("the RPC is on a different chain");
const from = createWalletClient({ account: mnemonicToAccount(d.mnemonic), chain, transport: http(d.rpc) });
for (let i = 1; i <= 8; i++) {
  const to = mnemonicToAccount(d.mnemonic, { addressIndex: i }).address;
  await pub.waitForTransactionReceipt({ hash: await from.sendTransaction({ to, value: parseEther(amount) }) });
  console.log(`${i} ${to} sent ${amount}`);
}
