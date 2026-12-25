// Times two real encryptions of one supplier's form with Zama's relayer for BSC testnet. Sends no transaction.
//   npx hardhat run scripts/one.tmp.ts          POOL=0x... binds them to another pool
// The default is the first deployment, which still has the old contract. That does not matter here: an
// encryption is bound to an address, not to the code behind it. The phrase is Hardhat's public one.
import { connect } from "../web/chain";
const POOL = (process.env.POOL ?? "0x3609a7959e4d4caf45dde598fbad4580076b637a") as `0x${string}`; const t = Date.now(), s = (m: unknown) => console.log(((Date.now() - t) / 1000).toFixed(1) + "s", m);
try {
  const c: any = await connect({ chainId: 97, rpc: "https://bsc-testnet.bnbchain.org", mnemonic: "test test test test test test test test test test test junk" }); c.use(POOL); s("ready");
  for (const i of [1, 2]) { const e = await c.encrypt(c.lender, [1n, 2n, 3n, 4n, 5n].map((value) => ({ type: "euint64", value }))); s(`encryption ${i}: ${e.encryptedValues.length} values, proof ${e.inputProof.length / 2} bytes`); }
} catch (e: any) { s((e.stack ?? String(e)).slice(0, 1200)); console.log(String(e.cause?.message ?? "").slice(0, 600)); }
process.exit();
