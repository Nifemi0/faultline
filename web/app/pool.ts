// One pool, seen by one wallet. Reads go to the network directly, and only signing goes through the wallet.
import { createPublicClient, encodeFunctionData, getAddress, http, isAddress, parseAbi, type Hex } from "viem";
import { bscTestnet, hardhat } from "viem/chains";
import faultline from "../../artifacts/contracts/Faultline.sol/Faultline.json";
import mock from "../../artifacts/contracts/mocks/MockCUSDC.sol/MockCUSDC.json";
import { TESTNET_RPC, TESTNET_TOKENS } from "../../lib/local.js";
import { encryption } from "../fhe";
import { accountOf, signer, useChain, type Found } from "./wallet";

export type Member = { address: Hex; submitted: boolean; consented: boolean; assessed: boolean; opened: boolean; attested: boolean; claimed: boolean };
export type State = {
  address: Hex; lender: Hex; verifier: Hex; token: Hex; cap: bigint; members: Member[]; rosterHash: Hex; reportedFor: Hex; assessed: number; nextSlot: number;
  drillsLeft: number; drillCount: number; reportCount: number; settledAt: number; repayers: number; releaseAfter: number; now: number;
};
export type Me = { wallet: Found; address: Hex };
type Value = { type: "euint64" | "euint8"; value: bigint };

const HOME = /^(localhost|127(\.\d+){3}|\[::1\])$/;
const TOKENS = parseAbi(["function mint(address to, uint256 amount)", "function approve(address spender, uint256 amount) returns (bool)", "function wrap(address to, uint256 amount)"]);
const { cUSDC, USDC } = TESTNET_TOKENS as Record<string, Hex>;
export const isMock = HOME.test(location.hostname) && !new URLSearchParams(location.search).has("testnet");
export const chain: any = isMock
  ? { ...hardhat, name: "Local test chain", rpcUrls: { default: { http: [`http://${location.hostname}:${new URLSearchParams(location.search).get("port") ?? 4245}`] } } }
  : { ...bscTestnet, name: "BNB Smart Chain Testnet", rpcUrls: { default: { http: [TESTNET_RPC] } } };
export const pub = createPublicClient({ chain, transport: http(), pollingInterval: isMock ? 80 : 1500 });
export const abi = faultline.abi as any;

let fhe: Promise<any> | undefined;
/** Loads the encryption on first use. It is large, and looking at a pool does not need it. */
const crypto_ = () => (fhe ??= encryption(pub, isMock).catch((e) => { fhe = undefined; throw e; }));
const pause = (n: number) => new Promise((done) => setTimeout(done, (isMock ? 60 : 700) * n));

// A public node may lag behind the one that took our transaction. Reading at the block of that transaction, or
// a newer one, means such a node fails and is asked again, instead of giving an old answer.
let head = 0n;
async function fresh<T>(ask: (blockNumber: bigint) => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) try {
    const now = await pub.getBlockNumber({ cacheTime: 0 });
    return await ask(now > head ? now : head);
  } catch (e: any) {
    const refused = e.walk?.((x: any) => x.name === "ContractFunctionRevertedError");
    if (n === 6 || (refused && !/header|not found|unknown block|missing trie/i.test(e.message))) throw e;
    await pause(n);
  }
}
const read = (address: Hex, functionName: string, args: unknown[] = [], at = abi) => fresh((blockNumber) => pub.readContract({ address, abi: at, functionName, args, blockNumber } as any)) as Promise<any>;

/** The code without the values set at deployment and without the compiler's note about the source text. */
function bare(code: string) {
  let c = code.toLowerCase();
  for (const at of Object.values((faultline as any).immutableReferences ?? {}).flat() as { start: number; length: number }[]) c = c.slice(0, 2 + at.start * 2) + "0".repeat(at.length * 2) + c.slice(2 + (at.start + at.length) * 2);
  return c.slice(0, -2 * (parseInt(c.slice(-4), 16) + 2));
}
/** A contract that only looks like a pool could take money or names. So only this project's code is accepted,
 *  with the token this page knows. Returns what is wrong, or nothing. */
export async function doubt(address: string): Promise<string | undefined> {
  if (!isAddress(address, { strict: false })) return "That is not an address. It starts with 0x and has 42 characters.";
  const at = getAddress(address), code = await fresh((blockNumber) => pub.getCode({ address: at, blockNumber }));
  if (!code) return `There is no pool at this address on ${chain.name}.`;
  if (bare(code) !== bare(faultline.deployedBytecode)) return "The contract at this address is not this version of Faultline. Do not use it.";
  if (!isMock && getAddress(await read(at, "token")) !== getAddress(cUSDC)) return "This pool uses a token that this page does not know. Do not use it.";
}

const fixed = new Map<Hex, { lender: Hex; verifier: Hex; token: Hex; cap: bigint }>();
export async function look(address: Hex): Promise<State> {
  if (!fixed.has(address)) {
    const [lender, verifier, token, cap] = await Promise.all(["lender", "verifier", "token", "cap"].map((f) => read(address, f)));
    fixed.set(address, { lender, verifier, token, cap });
  }
  // Everything at one block, so that the parts fit together.
  return fresh(async (blockNumber) => {
    const get = (functionName: string, args: unknown[] = []) => pub.readContract({ address, abi, functionName, args, blockNumber } as any) as Promise<any>;
    const [block, roster, rosterHash, reportedFor, ...n] = await Promise.all([pub.getBlock({ blockNumber }), get("roster"), get("rosterHash"), get("reportedFor"), ...["assessed", "nextSlot", "drillsLeft", "drillCount", "reportCount", "settledAt", "repayers", "releaseAfter"].map((f) => get(f))]);
    const [assessed, nextSlot, drillsLeft, drillCount, reportCount, settledAt, repayers, releaseAfter] = n.map(Number);
    const members = await Promise.all((roster as Hex[]).map(async (a) => {
      const [submitted, consented, isAssessed, opened, attested, claimed] = await get("memberStatus", [a]);
      return { address: a, submitted, consented, assessed: isAssessed, opened, attested, claimed };
    }));
    return { address, ...fixed.get(address)!, members, rosterHash, reportedFor, assessed, nextSlot, drillsLeft, drillCount, reportCount, settledAt, repayers, releaseAfter, now: Number(block.timestamp) };
  });
}
export const nominated = (pool: Hex, who: Hex): Promise<boolean> => read(pool, "nominated", [who]);
export const view = (pool: Hex, fn: string, args: unknown[] = []) => read(pool, fn, args);

// A payment that is under way when the page is reloaded must not be made twice. So this tab remembers the
// last transaction until the network has decided about it, and sends nothing new before that.
const PENDING = `faultline-pending-${chain.id}`;
const keep = (hash?: Hex) => { try { hash ? sessionStorage.setItem(PENDING, hash) : sessionStorage.removeItem(PENDING); } catch { /* storage is off */ } };
export const pending = () => { try { return (sessionStorage.getItem(PENDING) as Hex | null) ?? undefined; } catch { return undefined; } };
export async function finishPending(timeout = 120_000) {
  const hash = pending();
  if (!hash) return;
  try {
    const { blockNumber } = await pub.waitForTransactionReceipt({ hash, timeout });
    if (blockNumber > head) head = blockNumber;
  } catch (e) {
    // Forget it only if the network answers and does not know it any more.
    const known = await pub.getTransaction({ hash }).then(() => true, (x: any) => x.name !== "TransactionNotFoundError");
    if (known) throw new Error("Your last transaction is still waiting for the network. Look at it in your wallet, then try again.");
  }
  keep();
}
/** What the person is waiting for: their own wallet, or the network. */
export const hooks = { stage: (_: "wallet" | "network" | "") => {} };

/** Sends one transaction and waits for it. The contract is asked first, so a refusal costs nothing. */
async function send(me: Me, call: { address?: Hex; abi: any; functionName?: string; args?: unknown[]; bytecode?: Hex }) {
  await finishPending();
  await useChain(me.wallet, chain);
  if ((await accountOf(me.wallet, false)) !== me.address) throw new Error("The wallet has switched to another account. Connect again to go on with that one.");
  const wallet = signer(me.wallet, me.address, chain), account = me.address;
  let hash: Hex;
  if (call.bytecode) { hooks.stage("wallet"); hash = await wallet.deployContract({ ...call, account, chain } as any); }
  else {
    await fresh((blockNumber) => pub.simulateContract({ ...call, account, blockNumber } as any));
    const data = encodeFunctionData(call as any), estimate = await fresh(() => pub.estimateGas({ account, to: call.address, data }));
    const gas = (estimate * 12n) / 10n; // the network takes no transaction with more than 16,777,216
    hooks.stage("wallet");
    hash = await wallet.sendTransaction({ account, chain, to: call.address, data, gas: gas > 16_777_216n ? 16_777_216n : gas } as any);
  }
  keep(hash);
  hooks.stage("network");
  let instead: string | undefined;
  const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 240_000, onReplaced: (r) => { instead = r.reason; } });
  keep();
  hooks.stage("");
  if (receipt.blockNumber > head) head = receipt.blockNumber;
  if (instead === "cancelled" || instead === "replaced") throw new Error("This transaction was cancelled or replaced in the wallet.");
  if (receipt.status !== "success") throw new Error("The network took the transaction, but it failed.");
  return receipt;
}
export const write = (me: Me, pool: Hex, functionName: string, args: unknown[] = []) => send(me, { address: pool, abi, functionName, args });

export async function encrypt(me: Me, pool: Hex, values: Value[]) {
  return (await crypto_()).encryptValues({ values, contractAddress: pool, userAddress: me.address });
}

// One signature lets this page read for a day. It stays in memory, so a reload asks again.
const permits = new Map<string, { until: number; transportKeyPair: any; signedPermit: any }>();
export async function decrypt(me: Me, pool: State, handles: Hex[], contract: Hex = pool.address): Promise<(bigint | boolean)[]> {
  const f = await crypto_(), key = `${me.address} ${pool.address}`, now = Math.floor(Date.now() / 1000);
  let p = permits.get(key);
  if (!p || p.until < now + 600) {
    await useChain(me.wallet, chain); // most wallets refuse to sign for a chain they are not on
    const wallet = signer(me.wallet, me.address, chain), transportKeyPair = await f.generateTransportKeyPair();
    const start = Math.min(Number((await pub.getBlock()).timestamp), now) - 60;
    hooks.stage("wallet");
    const signedPermit = await f.signLegacyDecryptionPermit({
      contractAddresses: [pool.address, pool.token], startTimestamp: start, durationSeconds: 86400, transportKeyPair, signerAddress: me.address,
      signer: { signTypedData: (x: any) => wallet.signTypedData({ ...x, account: me.address }) },
    });
    hooks.stage("");
    permits.set(key, p = { until: start + 86400, transportKeyPair, signedPermit });
  }
  // A fresh value can take a moment to become readable, so a refusal is only believed after a few tries.
  for (let n = 1; ; n++) try {
    const out = await f.decryptValues({ encryptedValues: handles, contractAddress: contract, transportKeyPair: p.transportKeyPair, signedPermit: p.signedPermit });
    return out.map((v: any) => (typeof v.value === "number" ? BigInt(v.value) : v.value));
  } catch (e) { if (n >= (isMock ? 1 : 5)) throw e; await pause(n * 2); }
}

// ---- money
export async function balance(me: Me, pool: State): Promise<bigint> {
  const h: Hex = await read(pool.token, "confidentialBalanceOf", [me.address], mock.abi);
  return BigInt(h) === 0n ? 0n : ((await decrypt(me, pool, [h], pool.token))[0] as bigint);
}
/** Lets the pool take a payment for an hour, not for good. */
export async function letPay(me: Me, pool: State, before: () => void) {
  if (await read(pool.token, "isOperator", [me.address, pool.address], mock.abi)) return;
  before();
  await send(me, { address: pool.token, abi: mock.abi, functionName: "setOperator", args: [pool.address, pool.now + 3600] });
}
/** Free test dollars, encrypted. On BSC testnet these are Zama's own test tokens. */
export async function testMoney(me: Me, pool: State, amount: bigint, step: (n: number, of: number) => void) {
  const calls = isMock ? [[pool.token, mock.abi, "mint", [me.address, amount]]] : [[USDC, TOKENS, "mint", [me.address, amount]], [USDC, TOKENS, "approve", [cUSDC, amount]], [cUSDC, TOKENS, "wrap", [me.address, amount]]];
  for (const [i, [address, a, functionName, args]] of (calls as any[]).entries()) { step(i + 1, calls.length); await send(me, { address, abi: a, functionName, args }); }
}
export async function openPool(me: Me, verifier: Hex, cap: bigint, drills: bigint, step: (what: string) => void): Promise<Hex> {
  let token = cUSDC;
  if (isMock) { step("Creating test money"); token = (await send(me, { abi: mock.abi, bytecode: mock.bytecode as Hex })).contractAddress as Hex; }
  step("Opening the pool");
  return getAddress((await send(me, { abi, bytecode: faultline.bytecode as Hex, args: [verifier, token, cap, drills] })).contractAddress as Hex);
}
