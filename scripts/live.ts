// The whole story on BSC testnet with Zama's real encryption, without the page.
//   DEMO_MNEMONIC=... BSC_TESTNET_PRIVATE_KEY=... npm run live     (the key only pays gas to the demo accounts)
//   POOL=0x... carries on with a pool that an earlier run left unfinished
//   LOCAL=http://127.0.0.1:4245 npm run live     rehearses the same steps on a local chain, without keys
// It prints steps, results and addresses. Never a key, never a salt.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createWalletClient, formatEther, http, keccak256, parseEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { canonicalize, checkSlots, evidenceHash, rosterHashOf, slotsFor, toId } from "../lib/ids.js";
import { DRILLS, TICKET, connect, type Tx } from "../web/chain";
import { NEWCOMER, START } from "../web/story";

const local = process.env.LOCAL;
const rpc = local ?? "https://bsc-testnet.bnbchain.org";
const c = await connect(local ? { chainId: 31337, rpc } : { chainId: 97, rpc, mnemonic: process.env.DEMO_MNEMONIC });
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
if (!local) {
  const chain = { id: 97, name: "BSC testnet", nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 }, rpcUrls: { default: { http: [rpc] } }, fees: { maxPriorityFeePerGas: 100_000_000n } };
  const payer = createWalletClient({ account: privateKeyToAccount(process.env.BSC_TESTNET_PRIVATE_KEY as Hex), chain, transport: http(rpc) });
  for (const [i, a] of c.accounts.slice(0, 8).entries()) {
    const want = parseEther(i === 0 ? "0.0082" : "0.00045"); // a full story used 0.0067 and 0.00024 at the minimum fee
    const has = await c.pub.getBalance({ address: a.address });
    if (has * 2n < want) await c.pub.waitForTransactionReceipt({ hash: await payer.sendTransaction({ to: a.address, value: want - has }) });
  }
  say("gas is in place");
}

if (process.env.POOL) c.use(process.env.POOL as Hex);
else await c.open();
say(`pool ${c.address}`);

// Every step first looks whether an earlier run has done it.
const status = async (p: Person) => {
  const [submitted, consented, , opened, attested, claimed] = await c.read("memberStatus", [p.who.address]);
  return { submitted, consented, opened, attested, claimed };
};
const count = async (fn: string) => Number(await c.read(fn));

async function admit(p: Person) {
  if (((await c.read("roster")) as string[]).includes(p.who.address)) return;
  if (!(await c.read("nominated", [p.who.address]))) await c.write(c.lender, "nominate", [p.who.address]);
  await c.write(c.verifier, "admit", [p.who.address]);
}
/** A supplier works out the list it agrees to from the names it was shown. It does not take the chain's word. */
const listOf = (members: Person[]) => rosterHashOf({ chainId: c.chainId, pool: c.address, members: members.map((p) => p.who.address) });

/** The salt that the verifier hands to one supplier in private. Here it comes from the verifier's signature, so
 *  that a run that carries on with an older pool finds it again without anybody storing it. */
const whose = async (p: Person) => ({
  pool: c.address, supplier: p.who.address,
  salt: keccak256(await c.verifier.signMessage({ message: `Faultline salt, chain ${c.chainId}, pool ${c.address}, supplier ${p.who.address}` })),
});

async function seal(p: Person, members: Person[]) {
  if ((await status(p)).submitted) return;
  const values = [...slotsFor(p.deps, await whose(p)), TICKET].map((value) => ({ type: "euint64" as const, value }));
  const e: any = await again("encrypt", () => c.encrypt(p.who, values));
  const [a, b, d, f, q] = e.encryptedValues;
  await c.write(p.who, "submit", [[a, b, d, f], q, e.inputProof, listOf(members)]);
  say(`${p.name} sealed`);
}
/** The verifier reads what was really submitted, compares it with the documents and records a salted hash. */
async function check(p: Person) {
  const { opened, attested } = await status(p);
  if (attested) return;
  if (!opened) await c.write(p.who, "openToVerifier");
  const ids: unknown[] = await dec(c.verifier, await c.read("idHandles", [p.who.address]));
  const names = p.deps.map(canonicalize), secret = await whose(p), { ok, missing, unexplained } = checkSlots(ids as bigint[], names, secret);
  assert.ok(ok, `${p.name} submitted something other than its documents say: ${missing.length} names missing, ${unexplained} numbers nobody can explain`);
  await c.write(c.verifier, "attest", [p.who.address, evidenceHash({ chainId: c.chainId, pool: c.address, supplier: p.who.address, salt: secret.salt, names })]);
  say(`${p.name} checked against its documents`);
}
async function assess(n: number) {
  while ((await count("assessed")) < n) await c.write(c.lender, "assessNext");
  say(`all ${n} compared, still encrypted`);
}
/** Fails the first supplier's first dependency. A real lender cannot know which of the four slots that is. */
async function drill() {
  const mine: unknown[] = await dec(people[0].who, await c.read("idHandles", [people[0].who.address]));
  const slot = mine.indexOf(toId(people[0].deps[0], c.address));
  const e: any = await again("encrypt", () => c.encrypt(c.lender, [{ type: "euint8", value: BigInt(slot) }]));
  await c.write(c.lender, "drill", [e.encryptedValues[0], e.inputProof]);
}
async function outcome(id: number) {
  const d = await c.read("drillAt", [BigInt(id)]);
  const [fell, loss] = (await dec(c.lender, [d.collapsed, d.loss])) as bigint[];
  say(`drill ${id + 1} of ${DRILLS}: ${fell} of ${d.members} fall, ${usd(loss)} behind them`);
  assert.equal(fell, 3n);
}
async function refused(who: any, h: Hex) {
  try { await c.decryptOnce(who, [h]); return false; } catch (e: any) { say(`refused: ${String(e.message).split("\n")[0].slice(0, 140)}`); return true; }
}

const five = people.slice(0, 5);
const newcomer = people[5];
if ((await count("assessed")) < 5) {
  for (const p of five) await admit(p);
  say("five suppliers admitted");
  for (const p of five) await seal(p, five);
  for (const p of five) await check(p);
  await assess(5);
}
if ((await count("drillCount")) < 1) await drill();
await outcome(0);

await admit(newcomer);
if ((await count("assessed")) < 6) {
  for (const p of five) if (!(await status(p)).consented) await c.write(p.who, "consent", [listOf(people)]);
  await seal(newcomer, people);
  await check(newcomer);
  await assess(6);
}
if ((await count("drillCount")) < 2) await drill();
await outcome(1);

const [secret] = (await c.read("idHandles", [people[0].who.address])) as Hex[];
const advance = (await c.read("advanceHandle", [people[0].who.address])) as Hex;
assert.ok(await refused(c.lender, secret), "the lender must not read an identifier");
assert.ok(await refused(c.lender, advance), "nor an advance");
assert.ok(await refused(people[1].who, secret), "another supplier must not read an identifier either");

// One step sets every advance aside. After it each supplier collects its own, in any order.
await c.write(c.lender, "settle");
say("settled");
let total = 0n;
for (const p of people) {
  if (!(await status(p)).claimed) await c.write(p.who, "claim");
  const got: bigint = await again("balance", () => c.balance(p.who));
  total += got;
  say(`${p.name} holds ${usd(got)}`);
}
assert.equal(total, 5n * TICKET, "five advances paid, one refused");

const gas = c.log.reduce((n: bigint, x: Tx) => n + x.gas, 0n);
const by = new Map<string, bigint>();
for (const x of c.log) by.set(x.who, (by.get(x.who) ?? 0n) + x.gas);
say(`done. ${c.log.length} transactions, ${gas} gas, ${formatEther(gas * 100_000_000n)} tBNB at the minimum fee, ${usd(total)} held by suppliers`);
say(`gas in millions: ${[...by].map(([who, n]) => `${who} ${(Number(n) / 1e6).toFixed(1)}`).join(", ")}`);
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ pool: c.address, transactions: [...c.log].reverse().map(({ who, what, hash, gas }) => ({ who, what, hash, gas: Number(gas) })) }, null, 1));
process.exit();
