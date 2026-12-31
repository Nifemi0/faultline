// Everything the page does goes through here, and every result comes back from the contract.
// Local: Zama's cleartext mock on chain 31337. BSC testnet: the real relayer and coprocessor.
import { createPublicClient, createWalletClient, encodeDeployData, encodeFunctionData, http, parseAbi, type Hex } from "viem";
import { mnemonicToAccount, type HDAccount } from "viem/accounts";
import { bscTestnet as bscTestnetViem, hardhat, sepolia as sepoliaViem } from "viem/chains";
import { bscTestnet, sepolia } from "@fhevm/sdk/chains";
import { createFhevmClient, setFhevmRuntimeConfig } from "@fhevm/sdk/viem";
import { createFhevmCleartextClient } from "@fhevm/sdk/viem/cleartext";
import pool from "../artifacts/contracts/Faultline.sol/Faultline.json";
import mock from "../artifacts/contracts/mocks/MockCUSDC.sol/MockCUSDC.json";
import { LOCAL_FHEVM, TESTNET_TOKENS } from "../lib/local.js";
import { sendOnce } from "./send";

export type Deployment = { chainId: 31337 | 97; rpc: string; mnemonic?: string };
export type Tx = { who: string; what: string; hash: Hex; block: bigint; gas: bigint; input: Hex };
type Value = { type: "euint64" | "euint8"; value: bigint };

// Hardhat's public development phrase. It controls nothing outside a local chain.
const DEV = "test test test test test test test test test test test junk";

const SEPOLIA = "https://ethereum-sepolia-rpc.publicnode.com";
const { cUSDC: CUSDC, USDC } = TESTNET_TOKENS as Record<string, Hex>;
const TOKENS = parseAbi(["function mint(address to, uint256 amount)", "function approve(address spender, uint256 amount) returns (bool)", "function wrap(address to, uint256 amount)"]);

export const CAP = 200_000_000000n;
export const TICKET = 100_000_000000n;
export const POOL_MONEY = 1_000_000_000000n;
/** The most the contract allows (MAX_DRILLS). A pool never gets more, and they do not refill. */
export const DRILLS = 3n;

/** The page cannot work with the settings it was given. The text is for whoever opened the page. */
export class Setup extends Error { title: string; constructor(title: string, text: string) { super(text); this.title = title; } }
const BAD = "This copy of the demo is not set up properly.", FIX = "Nothing was sent. Only the person who runs this page can fix it.";
const NETWORKS: Record<number, string> = { 1: "Ethereum's main network", 56: "BNB Chain's main network", 97: "BNB Chain's test network", 31337: "a local test chain", 11155111: "Ethereum's test network" };
const network = (id: number) => NETWORKS[id] ?? `an unknown network (number ${id})`;

let asked = 0;
/** For how many milliseconds the network has left our questions without any answer. */
export const silence = () => (asked ? Date.now() - asked : 0);

export async function connect(d: Deployment) {
  if (d?.chainId !== 31337 && d?.chainId !== 97) throw new Setup(BAD, `Its settings name a network that this demo does not know. ${FIX}`);
  if (!/^https?:\/\/[^\s/]/.test(d.rpc)) throw new Setup(BAD, `Its settings hold no proper address for the network. ${FIX}`);
  let accounts: HDAccount[];
  try {
    if (d.chainId === 97 && !d.mnemonic) throw 0;
    accounts = Array.from({ length: 9 }, (_, i) => mnemonicToAccount(d.mnemonic ?? DEV, { addressIndex: i }));
  } catch { throw new Setup(BAD, `The secret phrase for its test accounts is missing or has a mistake in it. ${FIX}`); }
  const isMock = d.chainId === 31337;
  const chain = isMock ? { ...hardhat, rpcUrls: { default: { http: [d.rpc] } } } : { ...bscTestnetViem, fees: { maxPriorityFeePerGas: 100_000_000n }, rpcUrls: { default: { http: [d.rpc] } } }; // the network refuses a smaller tip
  const transport = http(d.rpc, { onFetchRequest: () => { asked ||= Date.now(); }, onFetchResponse: () => { asked = 0; } });
  const pub = createPublicClient({ chain, transport, pollingInterval: isMock ? 60 : 1500 });
  const there = await pub.getChainId();
  if (there !== d.chainId) throw new Setup("This page reached the wrong network.", `It needs ${network(d.chainId)}, but the address in its settings leads to ${network(there)}. ${FIX}`);
  setFhevmRuntimeConfig({});
  const fhe: any = isMock
    ? createFhevmCleartextClient({ publicClient: pub as any, chain: LOCAL_FHEVM as any })
    : createFhevmClient({
      publicClient: pub as any, chain: bscTestnet,
      // Zama records its public key on Ethereum, so the SDK checks the key it downloads against Sepolia.
      options: { keyVerification: { chain: sepolia, client: createPublicClient({ chain: sepoliaViem, transport: http(SEPOLIA) }) as any } },
    });
  await fhe.ready;

  const wallet = (a: HDAccount) => createWalletClient({ account: a, chain, transport });
  const log: Tx[] = [];
  const names = new Map<string, string>();

  // A public RPC is many machines, and some lag. Reading at the block of our own last transaction means
  // a machine that has not seen it yet fails, and is asked again, instead of giving an old answer.
  let head = 0n;
  const pause = (n: number) => new Promise((done) => setTimeout(done, 700 * n));
  async function fresh<T>(ask: (at: { blockNumber?: bigint }) => Promise<T>): Promise<T> {
    for (let n = 1; ; n++) {
      try { return await ask(head ? { blockNumber: head } : {}); } catch (e: any) {
        const refused = e.walk?.((x: any) => x.name === "ContractFunctionRevertedError");
        if (n === 8 || (refused && !/header|not found|unknown block|missing trie/i.test(e.message))) throw e;
        // A public RPC forgets old blocks within about a minute. After a longer pause, move on to the newest one.
        if (/missing trie|pruned|historical state|state (is )?not available/i.test(e.message)) {
          const now = await pub.getBlockNumber({ cacheTime: 0 }).catch(() => 0n);
          if (now > head) { head = now; continue; }
        }
        await pause(n);
      }
    }
  }

  /** Nothing has been sent yet, so this may be tried again freely. */
  async function calmly<T>(prepare: () => Promise<T>): Promise<T> {
    for (let n = 1; ; n++) try { return await prepare(); } catch (e) { if (isMock || n === 6) throw e; await pause(n); }
  }
  // The next nonce by our own count, because a lagging machine still counts from the past.
  const nonces = new Map<string, number>();
  async function sendNow(who: HDAccount, what: string, call: any) {
    const { nonce, raw } = await calmly(async () => {
      const seen = await pub.getTransactionCount({ address: who.address, blockTag: "pending" });
      const nonce = Math.max(seen, nonces.get(who.address) ?? 0);
      const data = call.bytecode ? encodeDeployData(call) : call.abi ? encodeFunctionData(call) : undefined;
      const request = await wallet(who).prepareTransactionRequest({ to: call.address, data, value: call.value, nonce } as any);
      return { nonce, raw: await wallet(who).signTransaction(request as any) };
    });
    const r = await sendOnce(raw, {
      broadcast: (serializedTransaction) => pub.sendRawTransaction({ serializedTransaction }),
      receipt: (hash) => pub.getTransactionReceipt({ hash }).catch(() => undefined),
      pause: (n) => (isMock ? new Promise((done) => setTimeout(done, 60)) : pause(n)),
    });
    nonces.set(who.address, nonce + 1);
    if (r.blockNumber > head) head = r.blockNumber;
    if (r.status !== "success") throw new Error(`${what} reverted`);
    const t = await fresh(() => pub.getTransaction({ hash: r.transactionHash }));
    log.unshift({ who: names.get(who.address) ?? "anyone", what, hash: r.transactionHash, block: r.blockNumber, gas: r.gasUsed, input: t.input });
    return r;
  }
  // One account's transactions go out one after the other, however they are asked for.
  const lanes = new Map<string, Promise<unknown>>();
  function send(who: HDAccount, what: string, call: any) {
    const sent = (lanes.get(who.address) ?? Promise.resolve()).catch(() => {}).then(() => sendNow(who, what, call));
    lanes.set(who.address, sent);
    return sent;
  }
  async function deploy(art: any, args: unknown[], what: string) {
    return (await send(accounts[0], what, { abi: art.abi, bytecode: art.bytecode, args })).contractAddress as Hex;
  }

  let address: Hex;
  let token: Hex = CUSDC;
  const [lender, verifier] = accounts;

  const api = {
    isMock, chainId: d.chainId, accounts, names, log, lender, verifier, pub,
    get address() { return address; },
    get token() { return token; },
    /** Carry on with a pool that is already deployed. */
    use(at: Hex, coin = token) { address = at; token = coin; },
    /** Whether an earlier visit's pool is still there. A local chain forgets everything when it stops. */
    async holds(at: Hex) {
      for (let n = 1; n < 4; n++) { if (await pub.getCode({ address: at })) return true; await pause(isMock ? 0 : n); }
      return false;
    },

    /** Visitors share these accounts, and every visit uses up a little of their gas money. The lender tops up
     *  the verifier and the suppliers when one has too little for a whole story. Returns how many it topped up,
     *  or undefined if the lender itself has too little for `need` gas. */
    async fuel(need: bigint, before: (count: number) => void = () => {}) {
      if (isMock) return 0;
      const price = await calmly(() => pub.getGasPrice()), has = (a: HDAccount) => calmly(() => pub.getBalance({ address: a.address }));
      const short = (await Promise.all(accounts.slice(1, 8).map(async (a) => ((await has(a)) < 2_000_000n * price ? [a] : [])))).flat();
      if ((await has(lender)) < (need + BigInt(short.length) * 4_100_000n) * price) return undefined;
      if (short.length) before(short.length);
      for (const a of short) await send(lender, "top up", { address: a.address, value: 4_000_000n * price });
      return short.length;
    },

    /** A fresh pool. Locally this also creates the test token and mints the lender's money. */
    async open() {
      if (isMock) {
        token = await deploy(mock, [], "deploy test token");
        await send(lender, "mint", { address: token, abi: mock.abi, functionName: "mint", args: [lender.address, POOL_MONEY] });
      } else {
        await send(lender, "mint USDCMock", { address: USDC, abi: TOKENS, functionName: "mint", args: [lender.address, POOL_MONEY] });
        await send(lender, "approve", { address: USDC, abi: TOKENS, functionName: "approve", args: [CUSDC, POOL_MONEY] });
        await send(lender, "wrap into cUSDCMock", { address: CUSDC, abi: TOKENS, functionName: "wrap", args: [lender.address, POOL_MONEY] });
      }
      address = await deploy(pool, [verifier.address, token, CAP, DRILLS], "deploy Faultline");
      await send(lender, "setOperator", { address: token, abi: mock.abi, functionName: "setOperator", args: [address, 2 ** 47] });
      // The demo pays in at once, to keep the story short. A real lender should drill first; see README.
      const e = await api.encrypt(lender, [{ type: "euint64", value: POOL_MONEY }]);
      await api.write(lender, "fund", [e.encryptedValues[0], e.inputProof]);
    },
    async write(who: HDAccount, fn: string, args: unknown[] = []) {
      // Simulating first turns a revert into a named error instead of a failed transaction.
      await fresh((at) => pub.simulateContract({ address, abi: pool.abi, functionName: fn, args, account: who, ...at } as any));
      return send(who, fn, { address, abi: pool.abi, functionName: fn, args });
    },
    read: (fn: string, args: unknown[] = []) => fresh((at) => pub.readContract({ address, abi: pool.abi, functionName: fn, args, ...at } as any)) as Promise<any>,
    async balanceOrZero(who: HDAccount) {
      const h = (await fresh((at) => pub.readContract({ address: token, abi: mock.abi, functionName: "confidentialBalanceOf", args: [who.address], ...at } as any))) as Hex;
      return BigInt(h) === 0n ? 0n : api.balance(who);
    },
    async balance(who: HDAccount) {
      const h = (await fresh((at) => pub.readContract({ address: token, abi: mock.abi, functionName: "confidentialBalanceOf", args: [who.address], ...at } as any))) as Hex;
      return (await api.decrypt(who, [h], token))[0] as bigint;
    },
    encrypt: (who: HDAccount, values: Value[]) => fhe.encryptValues({ values, contractAddress: address, userAddress: who.address }),

    /** User decryption: `who` signs a permit and the access list decides. Throws if not allowed.
     *  A fresh value can take a moment to become readable, so a refusal is only believed after `tries`. */
    async decrypt(who: HDAccount, handles: Hex[], contract = address, tries = isMock ? 1 : 5): Promise<(bigint | boolean)[]> {
      for (let n = 1; ; n++) try { return await api.decryptOnce(who, handles, contract); } catch (e) { if (n >= tries) throw e; await pause(n * 2); }
    },
    async decryptOnce(who: HDAccount, handles: Hex[], contract = address): Promise<(bigint | boolean)[]> {
      const transportKeyPair = await fhe.generateTransportKeyPair();
      // A local chain that mines many blocks runs ahead of the wall clock, and the SDK rejects a future start.
      const now = Math.min(Number((await pub.getBlock()).timestamp), Math.floor(Date.now() / 1000));
      const signedPermit = await fhe.signLegacyDecryptionPermit({
        contractAddresses: [contract], startTimestamp: now - 60, durationSeconds: 86400,
        signerAddress: who.address, signer: { signTypedData: (x: any) => who.signTypedData(x) }, transportKeyPair,
      });
      const out = await fhe.decryptValues({ encryptedValues: handles, contractAddress: contract, transportKeyPair, signedPermit });
      return out.map((v: any) => (typeof v.value === "number" ? BigInt(v.value) : v.value));
    },
  };
  names.set(lender.address, "Lender");
  names.set(verifier.address, "Verifier");
  return api;
}
export type Chain = Awaited<ReturnType<typeof connect>>;
