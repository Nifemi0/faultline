# Verification

What was tested, how, and what was not. Checked between 24 and 31 December 2026. "Search extract" means that the page itself could not be opened and only quoted extracts in search results were read. Those are weaker than reading the page.

## The present contract, 25 December 2026

A security review on 24 December found that the first version let a lender work out single advances and guess names. This section is about the contract that replaces it. It ran on a local mock chain first, and on BSC testnet on 26 December (last section). Pools made on BSC testnet before that day hold the first version.

### Tests run

- `CASES=100 npm test`: 90 of 90 passed. 100 random pools of 5 to 8 suppliers went through joining, drills, reports, deposits, settlements, collections, repayments, releases and lapses in random order. After every move every value was compared with the plaintext model, and the books had to match what the pool holds. Among them: 35 advances refused by the covenant, 21 drills that returned a figure, 16 settlements that found too little money, 66 batches of repayments released. `SEED` picks other pools; a failure prints seed, case and moves.
- `npm run typecheck`: passed. It now covers the page and all scripts, which it skipped before.
- `npm run build`: passed.
- `npm run gate`: same figures as in the table further down.
- `npm run deploy:local`: the deploy script ran against a local chain, with three drills.
- `npm run live` with `LOCAL` set, so against a local chain: 60 transactions. Six suppliers, all checked before they were assessed, two drills with three falling, five advances of $100,000 paid and one of zero. The lender and another supplier were refused when they asked for an identifier or an advance.
- `npm run preflight:bsc`, 25 December: every check passed. It now asks the relayer for its public key the way the SDK does; before, a "not found" answer counted as healthy.
- **Faults put in on purpose:** 105 small faults, one at a time: 85 in the contract, 20 in the identifier and sending code. At first 101 made a test fail. The other four were two extra read grants, a deadline that did not start again after a deposit, and a transaction that failed on chain and counted as done. Tests were added, and now all 105 are caught.
- `npm run e2e`: passed in Chromium, on this contract with the new page. It covers the story on a desktop and by touch on a small phone, changed inputs that give another result, a broken connection, and a member list that does not match the one shown.
- Real encryption and real gas on BSC testnet: see [26 December](#the-present-contract-on-bsc-testnet-26-december-2026) and [the public demo](#the-public-demo-28-december-2026).

### What each call costs

A full pool of 8 with 4 slots each, from `npm test`. The test fails if any call uses more than three quarters of a limit.

| Call | HCU | Share of 20M | Depth, of 5M | Mock gas |
|---|---|---|---|---|
| `assessNext`, 1st member | 307,032 | 1.5% | 307,000 | 0.72M |
| 2nd member | 4,412,064 | 22.1% | 1,464,000 | 2.90M |
| 5th member | 9,026,064 | 45.1% | 1,950,000 | 5.75M |
| 6th member | 10,564,064 | 52.8% | 2,112,000 | 6.69M |
| 7th member | 12,102,064 | 60.5% | 2,274,000 | 7.60M |
| 8th member, **the most expensive call** | 13,640,064 | 68.2% | 2,436,000 | 8.52M |
| `drill`, 5 members | 6,302,064 | 31.5% | 2,231,000 | 6.83M |
| `drill`, 8 members | 10,004,064 | 50.0% | 3,377,000 | 8.87M |
| `report`, 8 members | 1,472,032 | 7.4% | 1,168,000 | 1.23M |
| `settle`, 8 members | 3,676,032 | 18.4% | 1,500,000 | 3.43M |
| `claim` | 910,064 | 4.6% | 369,000 | 0.98M |
| `repay` | 1,291,032 | 6.5% | 588,000 | 1.38M |
| `releaseRepayments` | 1,226,032 | 6.1% | 162,000 | 1.13M |
| `fund` | 748,064 | 3.7% | 369,000 | 1.09M |
| `withdraw` | 952,064 | 4.8% | 573,000 | 1.25M |
| `lapse` | 324,032 | 1.6% | 162,000 | 0.41M |
| `submit` | 0 | 0.0% | 0 | 1.17M |
| `openToVerifier` | 0 | 0.0% | 0 | 0.18M |
| `attest` | 0 | 0.0% | 0 | 0.05M |

Checking all four slots of a member in one call would need 19.06M HCU for the 6th member and fails for the 7th. That is why the work is split in two.

Mock gas includes the plaintext arithmetic, so it is not an estimate of real gas. Each of these calls was sent with BSC's cap of 16,777,216 gas and fitted in it.

### What the review found, and what became of it

| Finding | Now | Shown by |
|---|---|---|
| The evidence hash was unsalted, so names could be found by hashing guesses | Salted with 32 random bytes and bound to chain, pool and supplier | 7,200 guesses, with the right names among them, find nothing |
| The lender could read each advance and repayment from its own balance | The balance moves only by the total of a settlement or of a batch of repayments | 492 lender transactions around five collections learn the total only |
| Two suppliers could test guesses about the others, without documents | Nobody is assessed or drilled before the verifier has checked everybody. This was not enough until 31 December, see [below](#a-guess-among-the-fillers-31-december-2026) | Both forms of the attack are refused, with and without a real user |
| Twelve drills on unshuffled slots gave the exact group | Three drills at most, slots always shuffled | `npm run odds`: the exact group is certain 0.2% of the time. Twelve drills, even on shuffled slots: 71.9% |
| The worst dependency in the report could be a single supplier | Peaks only count dependencies with three suppliers or more | Report reads zero for a group of two |
| That figure never fell | Still true. It is named `peakLoss`, and the page and README say it is a peak | |
| The config said solc 0.8.27, the build used 0.8.39 | Both pinned to 0.8.39 | A test compares `package.json`, config, build info and the version stamp in the bytecode |
| A retry could send a transaction twice | Signed once; only that same signed transaction is ever repeated | A proxy that loses every answer |
| The page agreed to whatever list the chain returned | `rosterHashOf` works out the hash from the names shown | Compared with the contract |
| A mistyped cloud region passed and silently missed a match | Checked against a list, with a suggestion | |

Found while fixing, and closed too:

- One supplier that worked with the lender could tell it, from its own drill outcome, that the two of them share a dependency, although the lender's figure read zero. A supplier's outcome now obeys the limit of three as well.
- A drill or a peak from before a release of repayments, compared with one from after, gave the part of the batch that came from one group. The first release now ends the drills and freezes the peak.
- Money a supplier never collected would have been locked for good. The lender can send it back after 90 days (`lapse`).
- One member that failed verification would have made everybody after it start over. `remove(address)` lets go of any member that has not been assessed.

### A guess among the fillers, 31 December 2026

A stress test found that the row about guesses above was wrong. Unused slots held random numbers, and the verifier's check on the page and in `live.ts` only asked whether every name in the documents was among the four numbers. So a planted supplier with genuine documents could put a guess about somebody else in an unused slot and pass an honest verifier. The earlier test assumed that the verifier would notice.

| | Old check, guess right | Old check, guess wrong | Now |
|---|---|---|---|
| Two plants and a drill by the lender | reads 3 | reads 0 | both plants refused, nothing computed |
| Two plants alone, no lender, no drill | second plant refused | second plant paid in full | both plants refused, nothing computed |

Fillers now come from a salt that the verifier gives each supplier, and `checkSlots` accepts a list only if every number is explained. The contract did not change, so pools on BSC testnet need no replacement, but lists that were sealed before keep the weakness. The contract cannot tell whether a verifier did this check.

Other checks that day, on local chains with simulated encryption unless it says otherwise:

- 90 more random pools (seeds 9101 and 9102), all equal to the plaintext model. 4,651 random calls by every role in any order, of which 1,175 went through: the books added up after each one.
- 400,000 mangled names: no crash, and a name that is accepted always reads the same.
- The page keeps its pool after a reload in the middle of sealing, of a drill, of a newcomer joining and of the payout. Each call was sent once. It says so when the network stops answering, and explains a wrong network and wrong settings. `npm run e2e` covers all of this.
- `examples/integrate.mjs` ran from joining to payout with a separate key for each party.
- The BSC testnet code on the documentation page: a supplier read its own offer in the example pool, the lender was refused, and a list was encrypted. No transaction was sent.
- **The full story on BSC testnet with the page**, real encryption and the new fillers: pool [`0x6a46…361b`](https://testnet.bscscan.com/address/0x6a46a3ba37414e4a567d3654cc583d2b23c7361b), 63 transactions in 566 seconds, about 0.004 tBNB. The page was reloaded right after a `submit` and right after a `drill`, carried on both times, and sent each contract call once. The verifier accepted all six lists, three of five collapsed, then three of six, and $500,000 was paid out. The lender could read 2 of the 7 values it asked for, another supplier none. Read back from the chain: all six members submitted, consented, assessed, opened, attested and claimed, and the code matches `Faultline.sol` apart from the values set at creation.
- Not tested: a real browser wallet, Safari, Firefox, a real phone.

### Development tools

`npm audit --omit=dev` finds nothing. With the development tools it reports 13 high, down from 15. All 13 have one cause: `zod` 3 inside Hardhat 3.25.0, which is the newest Hardhat. The advisory is about running out of memory while checking oversized input, and the only input here is our own config file. Forcing `zod` 4.6.7 empties the list, but then Hardhat crashes on a mistake in the config instead of explaining it, so it is not forced. Neither `zod` nor `tmp` is in the page's bundle.

## Does Zama work on BSC testnet (chain 97)?

**Yes.** The contracts are live. Read-only check on 24 Dec: chain ID 97, code present at every Zama address below and at cUSDCMock.

| Evidence | Read directly |
|---|---|
| `@fhevm/solidity` **0.14.9** (9 Dec 2026, npm tag `next`) has `ZamaBscConfig` with chain 97 addresses. In the npm version list, 0.14.9-2 the same day is the first after 0.13.4 | yes |
| `@fhevm/solidity` **0.13.4**, which plain `npm install` gives you (`latest`), has no BSC entry and reverts with `ZamaProtocolUnsupported` on chain 97 | yes |
| `@fhevm/sdk` 0.14.10 (`next`) ships a `bscTestnet` chain. `@zama-fhe/sdk` 3.10.0 does too | yes |
| `@zama-fhe/relayer-sdk` 0.4.5, the older SDK, does not | yes |
| Official test token cUSDCMock on chain 97: `0xbD875FBC6048461f703691793049Da082CeF9e78` | yes, [zama-ai/protocol-registry](https://raw.githubusercontent.com/zama-ai/protocol-registry/main/tokenlist/bsc_testnet.tokenlist.json) |

Chain 97 addresses, identical in the Solidity package and both SDKs where each lists them: ACL `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`, executor `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`, KMS verifier `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`, input verifier `0xDd378841F0125656b97818d9d371e1027Df4c424`, relayer `https://relayer.testnet.zama.org`.

**Live limits, read from the chain:** 20,000,000 HCU and 5,000,000 depth per transaction, the same as the mock. The per-block cap is 281,474,976,710,655, effectively unlimited. No allowlist. The relayer, which encryption and decryption need, answered on 25 December and names a public key that can be downloaded.

## The gate: can FHE do the overlap?

**Passed in the mock.** Run with `npm run gate`, using Zama's current Hardhat plugin (0.14.2) and host contracts. Default limits: 20,000,000 HCU per transaction and 5,000,000 depth. BSC also caps a transaction at 16,777,216 gas ([Mendel notes](https://docs.bnbchain.org/announce/mendel-bsc/), search extract).

All pairs in one transaction, 64-bit hashed identifiers:

| Dependencies each | 1 pair | 3 suppliers | 4 | 5 | 6 |
|---|---|---|---|---|---|
| 3 | 1.27M | 3.86M | 7.75M | 12.94M | 19.42M (97%) |
| 4 | 2.28M | 6.89M | 13.80M | **over** | **over** |
| 5 | 3.58M | 10.78M | **over** | **over** | **over** |
| 8 | 9.19M | **over** | **over** | **over** | **over** |

"Over" means the mock reverted with `HCUTransactionLimitExceeded`. Cost grows with (suppliers squared) x (dependencies squared), so one big transaction is the wrong design.

**Cheaper algorithm:** a bitmap over a public list of up to 256 dependencies costs 0.155M per pair whatever the number each supplier has. All pairs: 1.77M for 5 suppliers, 2.66M for 6, 11.79M for 12. Trade-off in README.

**What was built:** each supplier is compared with earlier ones over two transactions. The costs are in the table at the top.

**The mock proves** the logic, access rules and HCU cost. **It does not prove** privacy, ciphertext handling, relayer behaviour, latency or real gas. It is not encryption.

## History: tests of the first version, 24 December 2026

These are about the first version of the contract, not the one in this repository. The security review later showed that they missed the leaks above.

- `CASES=100 npm test`: 20 of 20 passed. Every decrypted advance, report and drill matched the plaintext model on 100 random pools of 5 to 8 suppliers. 92 had a dependency behind three or more; the covenant refused 40 advances.
- `npm run e2e`: passed in Chromium. Covers three of five collapsing, an added supplier, the rerun, payout, reads refused to the lender and a stranger, and changed inputs giving a different result. No requests left the machine.
- `npm run deploy:local`: the deploy script ran on the local chain.
- Largest single transactions:

| Action | HCU | Share of limit | Depth | Mock gas |
|---|---|---|---|---|
| Assess the 5th member | 8.08M | 40% | 1.90M | 5.1M |
| Assess the 6th | 9.62M | 48% | 2.06M | 6.0M |
| Assess the 8th (maximum) | 12.69M | 63% | 2.38M | 8.5M |
| Drill, 5 members | 6.18M | 31% | 2.23M | 6.3M |
| Drill, 8 members | 9.80M | 49% | 3.38M | 8.8M |
| Pay out | 0.72M | 4% | 0.37M | 0.8M |

## First run on BSC testnet, 24 December 2026

**Both pools below hold the first version of the contract, with the leaks listed at the top. Do not show them as Faultline's present state, and do not let anybody enter real names there. The present contract's pool is in the last section.**

| Step | Result |
|---|---|
| Zama contracts and limits (`npm run preflight:bsc`) | Present. 20M per transaction, 5M depth, no useful per-block cap, allowlist off |
| Contract | Deployed: `0x3609a7959e4d4caf45dde598fbad4580076b637a`, 2.7M gas. Source not yet verified on the explorer |
| Demo pool | `0xcf280142262b22dcbdcf77661665e501383def8e` |
| Real encryption | Works, 9 to 11 seconds per supplier in Node |
| Five suppliers sealed, all compared, one drill | Every transaction succeeded |
| Reading back a value a supplier encrypted | Works, about 5 seconds |
| Reading back a **computed** value (advance, drill result, token balance) | **Not working yet.** Zama's relayer answers "queued" |
| Control without Faultline: wrap 5 test dollars in Zama's own token, read the balance | Also "queued", so this contract's logic is not the cause |
| Public RPC | Some machines lag and give old answers. `web/chain.ts` now reads at the block of its own last transaction and retries |
| Probe (`npm run probe`), 20:30 UTC: a separate contract that adds 17 and 25 and stores the constant 7 | Transaction succeeded; none of the answers came back, not even the constant. So the network was not finishing any computation for us, whatever the contract |
| Cause | **Confirmed by Zama.** status.zama.org, 24 December 2026, 19:20 UTC: "Decryption of recently created values on BNB testnet is currently delayed and may time out. We have identified the cause, a fix is being rolled out" |
| 25 December, 05:38 UTC | The same notice was still the newest entry in Zama's status feed. No "resolved" yet. Results came back later that morning, see below |

## Full run on BSC testnet, 25 December 2026, with the old contract

Zama's network started returning results again. `npm run probe` printed 17 + 25 = 42, and `npm run live` then finished the pool begun the day before, with every check passing. Transactions of this session are in `docs/testnet-run-old-contract.json`.

| Step | Result read back from the contract |
|---|---|
| Fail a hidden dependency, five suppliers | 3 of 5 fall |
| Add Tidewater Castings, an independent supplier, and rerun | 3 of 6 fall |
| Lender, then another supplier, tries to read Harbor Metals' identifier | Both refused |
| Payments, in test money | Harbor, Northgate, Ilara, Osei and Tidewater hold 100,000 each. Vantage, the third on the shared dependency, holds 0 |
| Time and cost | 219 seconds, 30 transactions, 15.3M gas, about 0.0015 tBNB at the minimum fee. This leaves out the first five seals and comparisons, done the day before |

Zama's status page still said "Degraded" at the time.

## The present contract on BSC testnet, 26 December 2026

Pool: `0xf736e10ef2c0aaca11f76a6df9c9d5389f43a632`. Its code on chain equals the compiled `Faultline.sol` of this repo, apart from the constructor's values.

| Check | Result |
|---|---|
| `npm run live`, a new pool from start to finish | Every check passed the first time. 311 seconds, 61 transactions, 40.1M gas, 0.0040 tBNB at the minimum fee. All 61 are in `docs/testnet-run.json`, and all succeeded |
| Drill with five suppliers, then with six | 3 of 5 fall, then 3 of 6 |
| Lender, then another supplier, tries to read Harbor Metals' identifier | Refused by Zama's network |
| Payments, in test money | Five suppliers hold 100,000 each. Vantage Optics holds 0 |
| The built page in desktop Chromium, on a second new pool | The whole story, no errors. Sealing and checking five suppliers took 237 s, each drill 51 to 56 s, the newcomer 83 s, paying 95 s |
| The built page at 390 px | Loads, fits, and shows the warning not to enter real suppliers. The story by touch was not run on testnet |

Zama's status page said "All services are online". **Not done:** source verification on the explorer (needs an Etherscan API key), a real phone, Safari, and more than one visitor at a time. All visitors share the same demo accounts, so two at once could get in each other's way.

## The public demo, 28 December 2026

https://faultline-pool.netlify.app serves the landing page and the demo, on BSC testnet with real encryption.

- Playing the whole story on the live page found two faults that the local chain cannot show. Both stopped the last step, the payout.
  1. The suppliers' accounts ran out of gas money after a few visits. The lender's account now tops them up before a story starts and before the payout. If the lender's account is short, the page says so and sends nothing.
  2. The page read the chain at the block of its own last transaction. The public RPC forgets old blocks within about a minute, so a visitor who paused got stuck. The page now moves on to the newest block.
- After the fixes, the pool that had stopped (`0x1BcF7242b78De4BF72979ee8Ca32AbC26e11E0d0`) was settled and paid with the same code after a pause of two minutes: five suppliers got $100,000, Vantage Optics got $0.
- **29 December: the whole story, payout included, was clicked through on the published page in one uncut recording**, with no errors. Sealing and checking took 200.5 s, the drill 45.8 s, the sixth supplier 71.8 s and the payout 95.5 s. The page showed $500,000 paid out and nothing for Vantage Optics.
- A story costs the lender about 0.0031 tBNB, plus top-ups. The recorded one used 0.0052 in all.

## The logo (29 December)

- `landing/faultline-logo.js` draws the coin. `node scripts/logo.mjs` writes the still versions from the same drawing. The landing page plays the opening once; in the app the coin follows what really happened (`mood()` in `web/main.ts`): the crack closes one step per sealed list, opens when a drill makes suppliers collapse, and closes when the sixth supplier joins. The browser test checks that order.
- Real encryption keeps the page busy for about ten seconds per supplier on our test machine, so the coin is drawn in a worker. Filmed in a real Chrome window with the page frozen for four seconds: it changed in 66 of 66 pictures. Without a worker, or if its file does not load, the page draws it.
- Checked in Chromium at eight sizes from 320 to 1920 pixels wide, and with reduced motion, where the coin stands still. Not checked: Safari, Firefox, real phones, and the coin during a paid run on the test network.

## The pages (30 December)

Both pages were checked in Chromium on a local chain, with an accessibility scan (axe-core 4) at each stop: the landing page at nine sizes from 320 to 1920 pixels wide, the demo at six from 320 to 1440 through the whole story.

- Fixed: hidden headings that a screen reader could not find; sealed boxes whose spoken name left out the code they show; a strip of suppliers that the keyboard could not scroll on a phone before the first list is sealed; a note squeezed into a narrow column on tablets; example entries cut off when six suppliers share a row; no preview when a link is shared.
- Left as it is: on a phone held sideways, the longest example entry is wider than its field. It scrolls inside the field.
- Not checked: a real phone, Safari, Firefox.

## The pool app (31 December, late)

`npm run e2e:app` plays a pool from opening to repayment in Chromium on a local chain: a lender, a verifier, five suppliers and a stranger, each in a separate browser with a simulated wallet that speaks EIP-6963 and EIP-1193, about 70 transactions in all.

- Tested on the way: refused prompts (connecting, opening, between sealing and opening the list, in the middle of the assessment); a wallet on another network that does not know ours; bad addresses, names, amounts and codes; a code meant for another supplier; a list that says more than the documents, the supplier's removal and its second try; a pool with too little money; a balance that is too low; a reload while a payment is under way, which is found and not made again; a change of account; a contract that is not a Faultline pool; no wallet at all.
- An accessibility scan (axe-core 4) and a check for overflow and small touch targets at 18 stops, at 320, 390 and 1280 pixels wide: nothing found.
- On BSC testnet, reading only: the app recognised the pool of 31 December by its code, moved the simulated wallet to the network, and read the lender's figures and two suppliers' offers with real encryption. It sent no transaction.
- **Not tested**: a real wallet, sending transactions on BSC testnet from this app, a wallet's own browser on a phone, Safari, Firefox.
- Known limits: the verifier must hand over each code outside the app; if its browser forgets them it needs its own copy; the assessment asks the wallet once for each step, nine times for five suppliers; repayments left in a batch wait up to 30 days.
