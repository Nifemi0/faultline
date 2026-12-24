# Faultline

*Your backup plan has the same point of failure as your original plan.*

A supplier-advance pool with one rule: **no single hidden dependency may carry more than a set amount of the pool's money.** Suppliers submit what they depend on in encrypted form. The contract finds shared dependencies on ciphertext, offers or refuses each advance, and lets the lender run a limited number of "fail this dependency" drills. Money moves in a confidential token (ERC-7984).

Built for the Zama track of the BNB Privacy Hackathon. **Status: complete on a local mock chain. Deployed on BSC testnet on 24 Dec 2026. Real encryption, sealing and the encrypted comparison run there; the full story has not finished there yet, because computed results have not come back from Zama's testnet (see VERIFICATION.md).**

![Three of five suppliers collapse](docs/collapse.png)

## Run it

Needs Node 22.23.4 or newer. No wallet, no keys, no compiler download.

```sh
npm ci
npm run demo        # local chain on 4245, page on http://127.0.0.1:4200
npm run e2e         # in a second terminal: drives the page in Chromium (needs Playwright)
npm test            # 20 tests; CASES=100 npm test for more random pools
npm run gate        # the feasibility measurements
npm run typecheck && npm run build
npm run live        # the whole story on BSC testnet; needs funded test wallets, see scripts/live.ts
```

## What happens

1. The lender nominates suppliers. A separate **verifier** admits them.
2. Each supplier encrypts four identifiers and a requested advance, and agrees to the exact member list.
3. `assessNext()` compares each supplier with the earlier ones. If the money behind any of its dependencies would pass the cap, its advance becomes zero. Only that supplier can read the result.
4. The lender picks a sealed slot and runs `drill()`. It reads how many suppliers fall and how much money is behind them. Each supplier can read only its own outcome.
5. To add a supplier, every current member must agree to the new list first.
6. Before being paid, a supplier opens its identifiers to the verifier, who compares them with documents and records a hash.

Nothing in the page is scripted. Edit the inputs and the result changes; `npm run e2e` checks that.

## Files

| Path | What it is |
|---|---|
| `contracts/Faultline.sol` | The pool, the covenant, drills, consent, payments |
| `contracts/mocks/MockCUSDC.sol` | Local test token. Refuses any chain but 31337 |
| `contracts/bench/GateBench.sol`, `scripts/gate.ts` | Feasibility benchmark |
| `lib/ids.js` | Turns a name into a 64-bit identifier |
| `lib/reference.js` | Plaintext model the tests compare against |
| `web/` | The page. `chain.ts` holds every chain call |
| `scripts/deploy.ts`, `preflight.mjs`, `fund-demo.mjs` | BSC testnet steps (see SUBMISSION.md) |

**How the sum works.** Each member's weight packs its advance in the low 56 bits and a 1 above them, so one encrypted sum gives both money and head count. Requests above `cap / 2` count as zero, which also rules out overflow. Checking only the new member's four slots is enough, because no other dependency's total changes.

## What mock mode proves

The mock runs Zama's own host contracts with plaintext arithmetic. It proves the contract logic, the access list, and the compute cost against Zama's price table (the mock enforces the limits). It does **not** prove privacy, real latency, real gas, or that the relayer and key network behave. In mock mode anyone can read the values; a test asserts this so nobody forgets.

## Threat model

### Who can read what

| Value | Supplier | Lender | Verifier | Public |
|---|---|---|---|---|
| Dependency identifiers | own | no | only if the supplier opens them | no |
| Requested advance | no one after submission | | | |
| Advance offered | own | no | no | no |
| Drill: own outcome | own | no | no | no |
| Drill: count and money lost | no | yes, zero if fewer than 3 suppliers | no | no |
| Pool total, worst dependency, its head count | no | yes, once per member list | no | no |
| Member addresses, order, timing, cap, number of drills | yes | yes | yes | yes |

All of this rests on Zama's network: a threshold of its key holders could decrypt everything.

### What outputs leak, and the limits on it

- **Guessing attacks.** Names are easy to guess, so there is no function that accepts a guessed identifier. Drills only target slots a member submitted, and the slot number is encrypted.
- **Fake suppliers.** A lender could plant a supplier that lists a guess, then drill it. Defences: the lender cannot admit members; every member must agree to every change of the list; nothing is computed below 5 members; counts below 3 read as zero; the drill budget is fixed at deployment and never refills.
- **Refusals.** A refused supplier learns that at least two earlier members share a dependency with it. With only two earlier members, it knows which two.
- **Before and after.** Two pool reports around one admission reveal the newcomer's advance by subtraction.
- **Counts of dependencies.** Hidden: everyone submits four, with random filler. A supplier with more than four must choose, and that is a real limit.
- **Matching across pools.** Identifiers are bound to the pool address, so two pools cannot be compared.

### Still open

- **A lender and verifier who collude, plus two planted suppliers, can test one guess per drill.** A test named `KNOWN GAP` shows it. Nothing on chain can tell a real company from a fake one. Suppliers must trust the verifier.
- **Omission.** Encryption cannot show that a supplier left something out. What helps: a paid supplier has given the verifier permanent read access to exactly what it submitted, so an omission can be proven after a real outage. What would help more: buyers countersigning purchase records, and a bond lost when an omission is proven. Neither is built.
- **The link to the real world.** The verifier's hash proves which document was seen, not that it is true.
- **A holdout** cannot freeze a pool (`removeLast` restores the earlier list) but can block any newcomer.
- **Repayment** is voluntary. The lender sees only totals, so real collections would need a disclosure rule.
- **The lender can withdraw** money before offers are claimed. A claim against an empty pool records zero, not a debt, and cannot be retried.
- Not audited.

## Identifiers

Two suppliers match only if they reach the same text, so free text is refused. Accepted forms: `lei:` and `gln:` (check digits verified), `port:` (UN/LOCODE) and `cloud:provider/region`. Case, spacing and Unicode forms are normalised, a short alias list maps known spellings, and the result is hashed with the pool address to 64 bits. Two suppliers naming the same thing at different levels ("the company" and "the plant") will not match.

## Why a chain at all?

The honest answer: **for the analysis alone, you do not need one.** Five companies and an off-chain MPC or private set intersection service could compute the same thing more cheaply, and large firms are unlikely to put even encrypted supply-chain data on a public chain. The membership list and the timing are public here, which alone may rule them out.

The chain earns its place when the answer **controls money**. The lender cannot override the covenant, suppliers can see the query budget and access rules before they submit, no party runs the server, and a refusal needs no explanation from anyone. That fits onchain credit pools and smaller suppliers better than a bank's third-party risk team. It would be stronger with real pool depositors who rely on the covenant, or with several lenders sharing one check.

## Scale

Cost per supplier grows with the number of earlier members. A pool of 8 with 4 slots peaks at 12.7M of 20M HCU in one transaction. Checking one slot per step instead of two would allow larger pools. If the possible dependencies come from a public list of at most 256, a bitmap is about 15 times cheaper per pair at 4 slots and 59 times at 8. It is not used because it limits what suppliers can declare and does not directly give the money behind each dependency. Measurements are in VERIFICATION.md.
