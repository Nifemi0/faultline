// A small app that uses a Faultline pool, with one key for each party. It takes the place of the demo page.
//   npm run demo                       in one terminal: starts the local chain
//   node examples/integrate.mjs        in another
// The documentation page shows parts of this file, and a test checks that they are the same.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseEther } from "viem";
import { generatePrivateKey, mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import { hardhat } from "viem/chains";
import { setFhevmRuntimeConfig } from "@fhevm/sdk/viem";
import { createFhevmCleartextClient } from "@fhevm/sdk/viem/cleartext";
import { LOCAL_FHEVM, LOCAL_RPC } from "../lib/local.js";
import { checkSlots, evidenceHash, newSalt, rosterHashOf, slotsFor } from "../lib/ids.js";

const artifact = (path) => JSON.parse(readFileSync(new URL(`../artifacts/contracts/${path}.json`, import.meta.url), "utf8"));
const faultline = artifact("Faultline.sol/Faultline"), mock = artifact("mocks/MockCUSDC.sol/MockCUSDC"), abi = faultline.abi;

// ---- the connection
const chain = hardhat, transport = http(process.env.RPC ?? LOCAL_RPC);
const pub = createPublicClient({ chain, transport, pollingInterval: 50 });
setFhevmRuntimeConfig({});
const fhe = createFhevmCleartextClient({ publicClient: pub, chain: LOCAL_FHEVM });
await fhe.ready;

// ---- three helpers
/** Sends one call and waits until it is on the chain. */
async function send(wallet, address, abi, functionName, args = []) {
  const { request } = await pub.simulateContract({ account: wallet.account, address, abi, functionName, args });
  const receipt = await pub.waitForTransactionReceipt({ hash: await wallet.writeContract(request) });
  if (receipt.status !== "success") throw new Error(`${functionName} failed`);
}
/** Encrypts numbers for one contract and one sender. Nobody else can use the result. */
const encrypt = (wallet, contractAddress, values) =>
  fhe.encryptValues({ values, contractAddress, userAddress: wallet.account.address });

/** Reads encrypted values that this wallet may read. The wallet signs a permit, which costs no gas. */
async function decrypt(wallet, contractAddress, encryptedValues) {
  const transportKeyPair = await fhe.generateTransportKeyPair();
  const now = Math.min(Number((await pub.getBlock()).timestamp), Math.floor(Date.now() / 1000));
  const signedPermit = await fhe.signLegacyDecryptionPermit({
    contractAddresses: [contractAddress], startTimestamp: now - 60, durationSeconds: 86400, transportKeyPair,
    signerAddress: wallet.account.address,
    signer: { signTypedData: (data) => wallet.signTypedData({ ...data, account: wallet.account }) },
  });
  const read = await fhe.decryptValues({ encryptedValues, contractAddress, transportKeyPair, signedPermit });
  return read.map((x) => x.value);
}

// ---- what each party does
/** The supplier encrypts its names and its request on its own device, then sends them. */
async function submit(supplier, pool, names, amount, salt, members) {
  const roster = rosterHashOf({ chainId: chain.id, pool, members }); // the members it was shown, not what the chain says
  const slots = slotsFor(names, { pool, supplier: supplier.account.address, salt });
  const sealed = await encrypt(supplier, pool, [...slots, amount].map((value) => ({ type: "euint64", value })));
  const [a, b, c, d, request] = sealed.encryptedValues;
  await send(supplier, pool, abi, "submit", [[a, b, c, d], request, sealed.inputProof, roster]);
  await send(supplier, pool, abi, "openToVerifier");
}

/** The verifier compares what was submitted with the supplier's documents. */
async function check(verifier, pool, supplier, namesOnPaper, salt) {
  const handles = await pub.readContract({ address: pool, abi, functionName: "idHandles", args: [supplier] });
  const seen = await decrypt(verifier, pool, handles);
  const whose = { pool, supplier, salt };
  const { ok, missing, unexplained } = checkSlots(seen, namesOnPaper, whose);
  if (!ok) throw new Error(`Do not attest: ${missing.length} names missing, ${unexplained} numbers unexplained`);
  const evidence = evidenceHash({ chainId: chain.id, ...whose, names: namesOnPaper });
  await send(verifier, pool, abi, "attest", [supplier, evidence]);
}

/** The supplier reads its offer. The same call by anybody else is refused. */
async function readOffer(wallet, pool, supplier) {
  const handle = await pub.readContract({ address: pool, abi, functionName: "advanceHandle", args: [supplier] });
  const [offer] = await decrypt(wallet, pool, [handle]);
  return offer; // in millionths of a dollar
}

// ---- a pool from start to finish
const bank = createWalletClient({ account: mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex: 19 }), chain, transport });
/** A new wallet of its own, with a little gas money. In a browser this is `custom(window.ethereum)` instead. */
async function newWallet() {
  const wallet = createWalletClient({ account: privateKeyToAccount(generatePrivateKey()), chain, transport });
  await pub.waitForTransactionReceipt({ hash: await bank.sendTransaction({ to: wallet.account.address, value: parseEther("1") }) });
  return wallet;
}
async function deploy(wallet, { abi, bytecode }, args = []) {
  return (await pub.waitForTransactionReceipt({ hash: await wallet.deployContract({ abi, bytecode, args }) })).contractAddress;
}
const usd = (n) => BigInt(n) * 1_000000n;
const papers = [["gln:4012345000009", "port:NLRTM"], ["port:SGSIN"], ["GLN: 4012345-000009"], ["cloud:aws/us-east-1"], ["gln:4012345000009"]];

const lender = await newWallet(), verifier = await newWallet(), suppliers = [];
for (const names of papers) suppliers.push({ wallet: await newWallet(), names, salt: newSalt() }); // the verifier makes the salts
const token = await deploy(lender, mock); // on BSC testnet, use cUSDCMock instead
const pool = await deploy(lender, faultline, [verifier.account.address, token, usd(200_000), 3n]);

const members = suppliers.map((s) => s.wallet.account.address);
for (const member of members) {
  await send(lender, pool, abi, "nominate", [member]);
  await send(verifier, pool, abi, "admit", [member]);
}
for (const s of suppliers) await submit(s.wallet, pool, s.names, usd(100_000), s.salt, members);
for (const s of suppliers) await check(verifier, pool, s.wallet.account.address, s.names, s.salt);
while ((await pub.readContract({ address: pool, abi, functionName: "assessed" })) < members.length) await send(bank, pool, abi, "assessNext"); // anyone may

const offers = [];
for (const s of suppliers) offers.push(Number(await readOffer(s.wallet, pool, s.wallet.account.address)) / 1e6);
console.log("Offers, each read with its supplier's own key:", offers.join(", "));
assert.deepEqual(offers, [100000, 100000, 100000, 100000, 0], "the third to name the same factory gets nothing");
await assert.rejects(readOffer(lender, pool, members[0]));
console.log("The lender asked for one and was refused.");

// The lender pays in, anyone settles, each supplier collects.
await send(lender, token, mock.abi, "mint", [lender.account.address, usd(500_000)]); // test money
await send(lender, token, mock.abi, "setOperator", [pool, 2 ** 47]);
const paidIn = await encrypt(lender, pool, [{ type: "euint64", value: usd(500_000) }]);
await send(lender, pool, abi, "fund", [paidIn.encryptedValues[0], paidIn.inputProof]);
await send(bank, pool, abi, "settle");
for (const s of suppliers) await send(s.wallet, pool, abi, "claim");
const events = await pub.getContractEvents({ address: pool, abi, fromBlock: 0n });
console.log(`Paid out. The pool announced ${events.length} events that an app can follow, such as ${[...new Set(events.map((e) => e.eventName))].slice(-3).join(", ")}.`);
