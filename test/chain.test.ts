// The page's own chain client (web/chain.ts) against a real HTTP node, and against one that loses its
// answers or lags behind, as public RPC addresses do.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import { after, before, describe, it } from "node:test";
import { network } from "hardhat";
import { encodeFunctionData, keccak256, parseAbi, type Hex } from "viem";
import { canonicalize, checkSlots, evidenceHash, newSalt, rosterHashOf, slotsFor } from "../lib/ids.js";
import { Setup, DRILLS, POOL_MONEY, TICKET, connect } from "../web/chain";
import { sendOnce } from "../web/send";

describe("the page's chain client", () => {
  let node: any, proxy: any, rpc: string;
  const trouble = { loseAnswers: false, oldNonces: false, first: undefined as any, lost: 0 };
  before(async () => {
    node = await network.createServer();
    const { address, port } = await node.listen();
    proxy = createServer(async (req, res) => {
      const body = await text(req);
      const ask = async (body: string) => (await fetch(`http://${address}:${port}`, { method: "POST", headers: { "content-type": "application/json" }, body })).text();
      if (trouble.first && body.includes("eth_sendRawTransaction")) { await ask(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [trouble.first] })); trouble.first = undefined; }
      const reply = await ask(body);
      if (trouble.loseAnswers && body.includes("eth_sendRawTransaction")) { trouble.lost++; return res.destroy(); }
      res.setHeader("content-type", "application/json");
      res.end(trouble.oldNonces && body.includes("eth_getTransactionCount") ? JSON.stringify({ ...JSON.parse(reply), result: "0x0" }) : reply);
    });
    await new Promise<void>((ready) => proxy.listen(0, "127.0.0.1", ready));
    rpc = `http://127.0.0.1:${proxy.address().port}`;
  });
  after(async () => { proxy.closeAllConnections(); proxy.close(); await node.close(); });

  it("takes six suppliers from sealing to payment", async () => {
    const c: any = await connect({ chainId: 31337, rpc });
    await c.open();
    assert.equal(await c.read("drillsLeft"), DRILLS);
    assert.equal(DRILLS, await c.read("MAX_DRILLS"));
    const shared = "gln:4012345000009";
    const people = [[shared], ["port:SGSIN"], ["GLN: 4012345-000009"], ["cloud:Amazon Web Services/us-east-1"], ["gln:40 12345 00000 9", "port:JPYOK"], ["port:GHTEM"]].map((deps, i) => ({ deps, who: c.accounts[i + 2] }));
    for (const { who } of people) { await c.write(c.lender, "nominate", [who.address]); await c.write(c.verifier, "admit", [who.address]); }
    const roster = await c.read("rosterHash");
    assert.equal(roster, rosterHashOf({ chainId: c.chainId, pool: c.address, members: people.map((p) => p.who.address) }));
    for (const { who, deps } of people) {
      const whose = { pool: c.address, supplier: who.address, salt: newSalt() };
      const e = await c.encrypt(who, [...slotsFor(deps, whose), TICKET].map((value) => ({ type: "euint64", value })));
      const [a, b, d, f, q] = e.encryptedValues;
      await c.write(who, "submit", [[a, b, d, f], q, e.inputProof, roster]);
      await c.write(who, "openToVerifier");
      const names = deps.map(canonicalize);
      const opened = await c.decrypt(c.verifier, await c.read("idHandles", [who.address]));
      assert.deepEqual(checkSlots(opened, deps, whose), { ok: true, missing: [], unexplained: 0 });
      await c.write(c.verifier, "attest", [who.address, evidenceHash({ chainId: c.chainId, ...whose, names })]);
    }
    while (Number(await c.read("assessed")) < 6) await c.write(c.lender, "assessNext");
    await c.write(c.lender, "settle");
    const held = [];
    for (const { who } of people) { await c.write(who, "claim"); held.push(await c.balance(who)); }
    assert.deepEqual(held, [TICKET, TICKET, TICKET, TICKET, 0n, TICKET]);
    await assert.rejects(c.write(c.verifier, "report"), /NotLender/, "a refusal has a name");
    await assert.rejects(c.decryptOnce(c.lender, [await c.read("advanceHandle", [people[0].who.address])]));
  });

  it("refuses settings it cannot work with, in plain words, before it sends anything", async () => {
    const said = async (d: any) => connect(d).then(() => "connected", (e) => (e instanceof Setup ? `${e.title} ${e.message}` : `raw: ${e.message}`));
    assert.match(await said({ chainId: 97, rpc, mnemonic: "test test test test test test test test test test test junk" }), /wrong network\. It needs BNB Chain's test network, .* leads to a local test chain\. Nothing was sent/);
    for (const mnemonic of [undefined, "", "not a phrase"]) assert.match(await said({ chainId: 97, rpc, mnemonic }), /not set up properly\. The secret phrase .* Nothing was sent/);
    for (const d of [undefined, {}, { chainId: 56, rpc }, { chainId: "97", rpc }]) assert.match(await said(d), /settings name a network that this demo does not know/);
    for (const bad of [undefined, "", "127.0.0.1:4245", 5]) assert.match(await said({ chainId: 31337, rpc: bad }), /no proper address/);
  });

  it("sends nothing twice when every answer is lost and the count of transactions is out of date", async () => {
    Object.assign(trouble, { loseAnswers: true, lost: 0 });
    const c: any = await connect({ chainId: 31337, rpc });
    const nonce = () => c.pub.getTransactionCount({ address: c.lender.address });
    const start = await nonce();
    await c.open();
    trouble.oldNonces = true; // from here on this machine says that nobody has ever sent anything
    await Promise.all([10, 11, 12].map((i) => c.write(c.lender, "nominate", [`0x${String(i).padStart(40, "0")}`]))); // all at once
    trouble.oldNonces = false;
    assert.equal(c.log.length, 8);
    assert.equal(trouble.lost, 8, "every answer was lost, and nothing was sent a second time");
    assert.equal((await nonce()) - start, 8);
    assert.equal(await c.balanceOrZero(c.lender), 0n, `the pool was funded once with ${POOL_MONEY}`);
    trouble.loseAnswers = false;
  });

  it("does not take a transaction for done that passes every check and then fails on chain", async () => {
    const c: any = await connect({ chainId: 31337, rpc });
    await c.open();
    const supplier = c.accounts[2].address;
    await c.write(c.lender, "nominate", [supplier]);
    const nonce = () => c.pub.getTransactionCount({ address: c.verifier.address });
    const [start, listed] = [await nonce(), c.log.length];
    // The lender changes its mind after the check and before the block.
    trouble.first = { from: c.lender.address, to: c.address, data: encodeFunctionData({ abi: parseAbi(["function withdrawNomination(address)"]), args: [supplier] }) };
    await assert.rejects(c.write(c.verifier, "admit", [supplier]), /admit reverted/);
    assert.equal((await nonce()) - start, 1, "it was sent once");
    assert.equal(c.log.length, listed, "and is not listed as done");
    await c.write(c.lender, "nominate", [supplier]);
    await c.write(c.verifier, "admit", [supplier]);
    assert.equal((await c.read("roster")).length, 1);
  });
});

describe("sending once", () => {
  const raw: Hex = "0x02c0ffee";
  const hash = keccak256(raw);
  /** A network that answers each broadcast as told, and has the receipt from a given look onwards. */
  const net = (answers: (string | null)[], arrives = Infinity) => {
    const seen = { sent: [] as Hex[], looks: 0, pauses: [] as number[] };
    return {
      seen,
      broadcast: async (r: Hex) => { seen.sent.push(r); const a = answers.length > 1 ? answers.shift() : answers[0]; if (a) throw new Error(a); },
      receipt: async (h: Hex) => { assert.equal(h, hash); return ++seen.looks >= arrives ? { ok: true } : undefined; },
      pause: async (n: number) => { seen.pauses.push(n); },
    };
  };

  it("broadcasts once and waits for the receipt", async () => {
    const n = net([null], 5);
    assert.deepEqual(await sendOnce(raw, n), { ok: true });
    assert.equal(n.seen.sent.length, 1);
  });

  it("takes a lost answer for what it is when the receipt is there", async () => {
    const n = net(["fetch failed"], 1);
    await sendOnce(raw, n);
    assert.equal(n.seen.sent.length, 1);
  });

  it("only ever repeats the same signed transaction, and waits longer each time", async () => {
    const n = net(["fetch failed", "502 Bad Gateway", "already known"], 4);
    await sendOnce(raw, n);
    assert.deepEqual(n.seen.sent, [raw, raw, raw]);
    assert.deepEqual(n.seen.pauses, [1, 1, 1, 2, 1]);
  });

  it("looks for the receipt when it hears that the nonce is used up", async () => {
    const n = net(["nonce too low"], 3);
    assert.deepEqual(await sendOnce(raw, n), { ok: true });
    assert.equal(n.seen.sent.length, 1);
  });

  it("says so when another transaction took the nonce, instead of sending again", async () => {
    const n = net(["nonce too low: next nonce 8, tx nonce 7"]);
    await assert.rejects(sendOnce(raw, n, { looks: 3 }), /seems to have gone first, and this one has no receipt/);
    assert.equal(n.seen.sent.length, 1);
  });

  it("gives up with the network's own words, or with the hash to look for", async () => {
    const refused = net(["insufficient funds for gas"]);
    await assert.rejects(sendOnce(raw, refused, { rounds: 3 }), /insufficient funds/);
    assert.equal(refused.seen.sent.length, 3);
    await assert.rejects(sendOnce(raw, net([null]), { rounds: 2, looks: 2 }), new RegExp(`No receipt yet for ${hash}`));
  });
});
