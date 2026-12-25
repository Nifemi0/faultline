# Verification

Checked 24 December 2026. "Search extract" means the page itself was unreachable from here and I read quoted extracts in search results. Those are weaker than reading the page.

## Hackathon

The BNB hackathon page was read directly on 24 Dec, after access was approved: https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon

| Claim | Result |
|---|---|
| Closes Fri 15 Jan 2027, 23:59 UTC | **Confirmed.** Zama track: "January 15, 2027 at 23:59 UTC" |
| A Zama track exists | **Confirmed.** "Confidential Onchain Finance" |
| Needs encrypted computation, BSC testnet, live demo | **Confirmed.** It must also be a **finance** app, with confidentiality essential to the use case |
| Submission items | **Confirmed.** Codebase, app website, X post, video pitch. The Zama track asks for a **three-minute video** and an **X thread or article**, plus contract and frontend code and clear documentation |
| Judging for this track | **Confirmed.** Use case, confidentiality design, functionality on BSC testnet, user experience, mainnet readiness. The 30/25/20/15/10 weights belong to the Four.meme track, not this one |
| Prize | **Confirmed.** 10,000 cUSDT, up to five winners, proposed split 3,500 / 2,500 / 2,000 / 1,000 / 1,000 |
| Eligibility, team size, identity checks | **Not stated** on that page. Ask developer@zama.org or check the registration form |

## Does Zama work on BSC testnet (chain 97)?

**Yes.** The contracts are live. Read-only check on 24 Dec: chain ID 97, code present at every Zama address below and at cUSDCMock.

| Evidence | Read directly |
|---|---|
| `@fhevm/solidity` **0.14.9** (9 Dec 2026, npm tag `next`) has `ZamaBscConfig` with chain 97 addresses. In the npm version list, 0.14.9-2 the same day is the first after 0.13.4 | yes |
| `@fhevm/solidity` **0.13.4**, which plain `npm install` gives you (`latest`), has no BSC entry and reverts with `ZamaProtocolUnsupported` on chain 97 | yes |
| `@fhevm/sdk` 0.14.10 (`next`) ships a `bscTestnet` chain. `@zama-fhe/sdk` 3.10.0 does too | yes |
| `@zama-fhe/relayer-sdk` 0.4.5, the older SDK, does not | yes |
| Official test token cUSDCMock on chain 97: `0xbD875FBC6048461f703691793049Da082CeF9e78` | yes, [zama-ai/protocol-registry](https://raw.githubusercontent.com/zama-ai/protocol-registry/main/tokenlist/bsc_testnet.tokenlist.json) |
| Other entrants report full encrypted runs on chain 97 | their READMEs, e.g. [blind-mandate](https://github.com/watarus/blind-mandate), [lattice](https://github.com/kaizen-builds/lattice) |

Chain 97 addresses, identical in the Solidity package and both SDKs where each lists them: ACL `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`, executor `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`, KMS verifier `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`, input verifier `0xDd378841F0125656b97818d9d371e1027Df4c424`, relayer `https://relayer.testnet.zama.org`.

**Live limits, read from the chain:** 20,000,000 HCU and 5,000,000 depth per transaction, the same as the mock. The per-block cap is 281,474,976,710,655, effectively unlimited. No allowlist. **Not verified:** the relayer (`relayer.testnet.zama.org` is blocked here), which encryption and decryption need.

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

**What was built:** each supplier is compared with earlier ones over two transactions. My first version used one transaction and failed at a pool of 8. Largest single transaction, from `npm test`:

| Action | HCU | Share of limit | Depth | Mock gas |
|---|---|---|---|---|
| Assess the 5th member | 8.08M | 40% | 1.90M | 5.1M |
| Assess the 6th | 9.62M | 48% | 2.06M | 6.0M |
| Assess the 8th (maximum) | 12.69M | 63% | 2.38M | 8.5M |
| Drill, 5 members | 6.18M | 31% | 2.23M | 6.3M |
| Drill, 8 members | 9.80M | 49% | 3.38M | 8.8M |
| Pay out | 0.72M | 4% | 0.37M | 0.8M |

Mock gas includes the plaintext arithmetic, so it is not an estimate of real gas.

**The mock proves** the logic, access rules and HCU cost. **It does not prove** privacy, ciphertext handling, relayer behaviour, latency or real gas. It is not encryption.

## Tests run

- `CASES=100 npm test`: 20 of 20 passed. Every decrypted advance, report and drill matched the plaintext model on 100 random pools of 5 to 8 suppliers. 92 had a dependency behind three or more; the covenant refused 40 advances.
- `npm run e2e`: passed in Chromium. Covers three of five collapsing, an added supplier, the rerun, payout, reads refused to the lender and a stranger, and changed inputs giving a different result. No requests left the machine.
- `npm run deploy:local`: the deploy script ran on the local chain.
- **Not run:** anything on BSC testnet, including the real-encryption path in `web/chain.ts`.

## Leads passed on from another chat

| Lead | Result |
|---|---|
| No FHE or on-chain rival | **Nothing contradicts it.** One search for this found none. That is not proof |
| None of about 150 entries does this | **Could not verify.** I saw about 20 entries in search results: payroll, auctions, vaults, payments, vesting, giving. None does this |
| Closest work is academic, 2018 and 2025 MPC papers | **Partly.** Found a [2025 paper](https://logicalhacking.com/publications/brucker.ea-confidential-supply-chains-2025/brucker.ea-confidential-supply-chains-2025.pdf) on supply-chain MPC and a [TU Delft thesis](https://repository.tudelft.nl/record/uuid:da8ea3ff-fbf8-465e-ada7-0852f1377d18). Neither extract is about shared-supplier detection. The 2018 paper was not found |
| Interos, Everstream, Altana, BitSight infer from outside data; Altana sells a private version | **Partly.** Extracts support Interos mapping sub-tiers with AI and Altana describing a federated design where data stays with each customer. Everstream and BitSight not confirmed |
| EU DORA makes banks assess concentration risk, including subcontractors | **Held up**, from extracts of [Article 29](https://www.springlex.eu/en/packages/dora/dora-regulation/article-29/). Read EUR-Lex before quoting. Good evidence of demand, but banks are the least likely to use a public chain, so it is not the main framing |
| Suppliers can omit | **True, unsolved.** See README |
| A buyer can add fake suppliers | **True.** Now limited and tested. Collusion with the verifier remains open |
| Big firms unlikely on a public chain | **Agreed**, and stated in README |
| 2 suppliers x 8 dependencies = 9.2M of 20M; 10 pairwise transactions | **Reproduced exactly: 9,192,000.** Ten transactions follows for 8 dependencies at one pair each. The design here needs 9 for five suppliers with 4 |
| The version tested had no BSC setup | **Held up.** 0.13.4 has none; 0.14.9 has it |

## First run on BSC testnet, 24 December 2026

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
| Has it worked for others? | Yes: another entry, cyberhooman/quietdesk, publishes decrypted results from this network dated 16 December 2026 |
| Cause | **Confirmed by Zama.** status.zama.org, 24 December 2026, 19:20 UTC: "Decryption of recently created values on BNB testnet is currently delayed and may time out. We have identified the cause, a fix is being rolled out" |

## Full run on BSC testnet, 25 December 2026

Zama's network started returning results again. `npm run probe` printed 17 + 25 = 42, and `npm run live` then finished the pool begun the day before, with every check passing. Transactions of this session are in `docs/testnet-run.json`.

| Step | Result read back from the contract |
|---|---|
| Fail a hidden dependency, five suppliers | 3 of 5 fall |
| Add Tidewater Castings, an independent supplier, and rerun | 3 of 6 fall |
| Lender, then another supplier, tries to read Harbor Metals' identifier | Both refused |
| Payments, in test money | Harbor, Northgate, Ilara, Osei and Tidewater hold 100,000 each. Vantage, the third on the shared dependency, holds 0 |
| Time and cost | 219 seconds, 30 transactions, 15.3M gas, about 0.0015 tBNB at the minimum fee. This leaves out the first five seals and comparisons, done the day before |

Zama's status page still said "Degraded" at the time. Not done yet: the browser page on BSC testnet, and source verification on the explorer.
