// The whole story on BSC testnet with Zama's real encryption, without the page.
//   DEMO_MNEMONIC=... BSC_TESTNET_PRIVATE_KEY=... npm run live     (the key only pays gas to the demo accounts)
//   POOL=0x... carries on with a pool that an earlier run left unfinished
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createWalletClient, formatEther, http, keccak256, parseEther, stringToHex, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { canonicalize, slotsFor, toId } from "../lib/ids.js";
import { TICKET, connect, type Tx } from "../web/chain";
import { NEWCOMER, START } from "../web/story";

const rpc = "https://bsc-testnet.bnbchain.org";
const c = await connect({ chainId: 97, rpc, mnemonic: process.env.DEMO_MNEMONIC });
const t0 = Date.now();
const say = (m: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s  ${m}`);
const usd = (v: bigint) => `$${v / 1_000000n}`;
const again = async <T>(what: string, f: () => Promise<T>): Promise<T> => {
  for (let i = 1; ; i++) {
    try { return await f(); } catch (e: any) {
      if (i === 4 || /revert/i.test(e.message)) throw e;
      say(`${what}: ${String(e.shortMessage ?? e.message).split("\n")[0].slice(0, 160)}. Trying again`);
      await new Promise((r) => setTimeout(r, 4000 * i));
    }
  }
};
const dec = (who: any, h: Hex[]) => again("decrypt", () => c.decrypt(who, h));
const people = [...START, NEWCOMER].map(([name, deps], i) => ({ name, deps, who: c.accounts[i + 2] }));
type Person = (typeof people)[0];
people.forEach((p) => c.names.set(p.who.address, p.name));

// Gas for the demo accounts: the lender does most of the work.
const chain = { id: 97, name: "BSC testnet", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: { default: { http: [rpc] } }, fees: { maxPriorityFeePerGas: 100_000_000n } };
const payer = createWalletClient({ account: privateKeyToAccount(process.env.BSC_TESTNET_PRIVATE_KEY as Hex), chain, transport: http(rpc) });
for (const [i, a] of c.accounts.slice(0, 8).entries()) {
  const want = parseEther(i === 0 ? "0.003" : "0.0004");
  const has = await c.pub.getBalance({ address: a.address });
  if (has * 2n < want) await c.pub.waitForTransactionReceipt({ hash: await payer.sendTransaction({ to: a.address, value: want - has }) });
}
say("gas is in place");

if (process.env.POOL) c.use(process.env.POOL as Hex);
else await c.open();
say(`pool ${c.address}`);

async function admit(p: Person) {
  const roster = (await c.read("roster")) as string[];
  if (roster.includes(p.who.address)) return;
  await c.write(c.lender, "nominate", [p.who.address]);
  await c.write(c.verifier, "admit", [p.who.address]);
}
async function seal(p: Person) {
  if (BigInt((await c.read("idHandles", [p.who.address]))[0]) !== 0n) return;
  const values = [...slotsFor(p.deps, c.address), TICKET].map((value) => ({ type: "euint64" as const, value }));
  const e = await again("encrypt", () => c.encrypt(p.who, values));
  const [a, b, d, f, q] = e.encryptedValues;
  await c.write(p.who, "submit", [[a, b, d, f], q, e.inputProof, await c.read("rosterHash")]);
  say(`${p.name} sealed`);
}
async function assess(n: number) {
  while (Number(await c.read("assessed")) < n) await c.write(c.lender, "assessNext");
  say(`all ${n} compared, still encrypted`);
}
async function drill() {
  const mine = await dec(people[0].who, await c.read("idHandles", [people[0].who.address]));
  const slot = mine.indexOf(toId(canonicalize(people[0].deps[0]), c.address));
  const e = await again("encrypt", () => c.encrypt(c.lender, [{ type: "euint8", value: BigInt(slot) }]));
  await c.write(c.lender, "drill", [e.encryptedValues[0], e.inputProof]);
  const id = (await c.read("drillCount")) - 1n;
  const d = await c.read("drillAt", [id]);
  const [fell, loss] = (await dec(c.lender, [d.collapsed, d.loss])) as bigint[];
  say(`drill: ${fell} of ${d.members} fall, ${usd(loss)} behind them`);
  return Number(fell);
}
async function refused(who: any, h: Hex) {
  try { await c.decryptOnce(who, [h]); return false; } catch (e: any) { say(`refused: ${String(e.message).split("\n")[0].slice(0, 140)}`); return true; }
}

const five = people.slice(0, 5);
if (((await c.read("roster")) as string[]).length < 6) {
  for (const p of five) await admit(p);
  say("five suppliers admitted");
  for (const p of five) await seal(p);
  await assess(5);
  assert.equal(await drill(), 3);
}
const newcomer = people[5];
await admit(newcomer);
const roster = await c.read("rosterHash");
if (Number(await c.read("assessed")) < 6) for (const p of five) await c.write(p.who, "consent", [roster]);
await seal(newcomer);
await assess(6);
assert.equal(await drill(), 3);

const secret = (await c.read("idHandles", [people[0].who.address]))[0] as Hex;
assert.ok(await refused(c.lender, secret), "the lender must not read an identifier");
assert.ok(await refused(people[1].who, secret), "another supplier must not read it either");

let total = 0n;
for (const p of people) {
  await c.write(p.who, "openToVerifier");
  const opened: unknown[] = await dec(c.verifier, await c.read("idHandles", [p.who.address]));
  const names = p.deps.map(canonicalize);
  assert.ok(names.every((n) => opened.includes(toId(n, c.address))));
  await c.write(c.verifier, "attest", [p.who.address, keccak256(stringToHex(names.join("\n")))]);
  await c.write(p.who, "claim");
  const got: bigint = await again("balance", () => c.balance(p.who));
  total += got;
  say(`${p.name} holds ${usd(got)}`);
}
const gas = c.log.reduce((n: bigint, x: Tx) => n + x.gas, 0n);
say(`done. ${c.log.length} transactions, ${gas} gas, ${formatEther(gas * 100_000_000n)} tBNB at the minimum fee, ${usd(total)} held by suppliers`);
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ pool: c.address, transactions: [...c.log].reverse().map(({ who, what, hash, gas }) => ({ who, what, hash, gas: Number(gas) })) }, null, 1));
process.exit();
