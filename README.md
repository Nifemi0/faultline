# Faultline

*Your backup plan has the same point of failure as your original plan.*

A supplier-advance pool with one rule: **no single hidden dependency may carry more than a set amount of the pool's money.** Suppliers submit what they depend on in encrypted form, and a verifier checks it against documents. The contract finds shared dependencies on ciphertext, offers or refuses each advance, and lets the lender run at most three "fail this dependency" drills. Money moves in a confidential token (ERC-7984).

Built for the Zama track of the BNB Privacy Hackathon. **Status: the full story runs on BSC testnet with real encryption, from a script (26 December 2026, pool [`0xf736…a632`](https://testnet.bscscan.com/address/0xf736e10ef2c0aaca11f76a6df9c9d5389f43a632)) and on the published page (29 December).** Pools made before 26 December hold an old version of the contract, which let a lender work out single advances. What has and has not been seen on testnet is in [VERIFICATION.md](VERIFICATION.md).

**Live demo: https://faultline-pool.netlify.app.** BSC testnet, no wallet needed, about nine minutes for the whole story. The encryption is real, but the demo hides nothing from its visitors: it plays every role with one shared set of public keys, so anyone can decrypt what is typed there, also later. Do not enter real suppliers. A real pool is private only when each party holds its own key. [Who can read what](#who-can-read-what) says what that covers.

![Three of five suppliers collapse](docs/collapse.png)

## Run it

Needs Node 22.23.4 or newer. No wallet, no keys, no compiler download.

```sh
npm ci
npm run demo        # local chain on 4245, page on http://127.0.0.1:4200
npm run e2e         # in a second terminal: drives the page in Chromium (needs Playwright)
npm run e2e:app     # the pool app, with eight simulated wallets
npm test            # 96 tests; CASES=100 npm test for more random pools
npm run gate        # the feasibility measurements
npm run odds        # how much three drills give away
npm run typecheck && npm run build
node examples/integrate.mjs   # while the demo runs: a separate app with one key per party
npm run live        # the whole story on BSC testnet; needs funded test wallets, see scripts/live.ts
```

## What happens

1. The lender nominates suppliers. A separate **verifier** admits them.
2. The verifier gives each supplier a random salt in private. The supplier encrypts four identifiers, in random order, and a requested advance. Slots it does not need hold fillers made from that salt. It agrees to the exact member list.
3. Each supplier opens its identifiers to the verifier, who compares them with documents and records a salted hash. Each of the four numbers must be a name in the documents or a filler that the salt explains. Nobody is assessed before everybody has been checked.
4. `assessNext()` compares each supplier with the earlier ones. If the money behind any of its dependencies would pass the cap, its advance becomes zero. Only that supplier can read the result.
5. The lender picks a sealed slot and runs `drill()`. It reads how many suppliers fall and how much money is behind them, or zero if fewer than three fall. Each supplier can read only whether it falls itself.
6. To add a supplier, every current member must agree to the new list first. The newcomer is then checked and assessed like the others.
7. `settle()` sets every approved advance aside in one step. After that each supplier collects its own with `claim()`. The lender sees its money fall once, by the total.
8. Repayments wait in the pool until three suppliers have paid back, or until nobody new has joined them for 30 days. Then `releaseRepayments()` hands the lender the sum. The first release ends the drills.

Nothing in the page is scripted. Edit the inputs and the result changes; `npm run e2e` checks that.

## The pool app

`web/app/` is a page for real use: `http://127.0.0.1:4200/app/` after `npm run demo`. Each person connects their own wallet, and the page shows what is theirs to do.

- **Lender**: opens a pool, proposes suppliers, runs the assessment, drills and reports, pays in, sets the advances aside, takes out what is free.
- **Verifier**: lets suppliers in, makes a private code for each, compares the sealed list with the documents. It is offered "Approve" only when every number is explained.
- **Supplier**: looks at the group, seals its list with its private code, reads its offer, collects, repays.

The private code is the salt from `lib/ids.js` with a check at its end, so that a code for another supplier or another pool is refused before anything is sent. The verifier hands it over outside the app, and its browser keeps a copy. The page accepts only contracts whose code is this repository's `Faultline.sol`, with the known test token. It never holds a key, and it sends no new transaction while an earlier one from the same tab is undecided. It has not been used with a real wallet yet; see VERIFICATION.md.

## Files

| Path | What it is |
|---|---|
| `contracts/Faultline.sol` | The pool, the covenant, drills, consent, evidence, payments |
| `contracts/mocks/` | Local test token, and a hostile one that calls the pool back. Both refuse any chain but 31337 |
| `contracts/bench/GateBench.sol`, `scripts/gate.ts` | Feasibility benchmark |
| `contracts/bench/Probe.sol`, `scripts/probe.ts` | Asks Zama's testnet for three computed values, to see whether it is working |
| `lib/ids.js`, `lib/regions.js` | Turns a name into a 64-bit identifier; fillers and the verifier's check; salted evidence; the hash of a member list |
| `lib/local.js` | The addresses of a local chain and of the test tokens |
| `examples/integrate.mjs` | A small app of its own, with one key for each party. Start here to use a pool from other software |
| `lib/reference.js` | Plaintext model the tests compare against |
| `lib/odds.js`, `scripts/odds.mjs` | How far a lender gets with its drills |
| `lib/world.ts`, `test/` | The tests. `attacks.test.ts` repeats every attack from the security review |
| `web/` | The demo page. `chain.ts` holds every chain call, `send.ts` sends each transaction exactly once, `coin.ts` and `coin.worker.ts` show the logo |
| `landing/` | The landing page, which acts out the idea with made-up numbers and is not connected to a chain, and the documentation page in `landing/docs/` |
| `landing/faultline-logo.js`, `scripts/logo.mjs` | Draws the coin; writes its still versions |
| `scripts/site.mjs` | `npm run site` puts the landing page and the demo in one folder to host |
| `scripts/e2e.mjs` | Drives the demo in Chromium |
| `web/app/` | The pool app: `wallet.ts` (the visitor's wallet), `pool.ts` (one pool), `main.ts` (the three screens) |
| `scripts/e2e-app.mjs` | Plays a pool on the pool app with eight simulated wallets |
| `scripts/deploy.ts`, `preflight.mjs`, `fund-demo.mjs`, `live.ts` | BSC testnet steps (see [SUBMISSION.md](SUBMISSION.md)) |

**How the sum works.** Each member's weight packs its advance in the low 56 bits and a 1 above them, so one encrypted sum gives both money and head count. Requests above `cap / 2` count as zero, which also rules out overflow. Checking only the new member's four slots is enough, because no other dependency's total changes.

## What mock mode proves

The mock runs Zama's own host contracts with plaintext arithmetic. It proves the contract logic, the access list, and the compute cost against Zama's price table (the mock enforces the limits). It does **not** prove privacy, real latency, real gas, or that the relayer and key network behave. In mock mode anyone can read the values; a test asserts this so nobody forgets.

## Threat model

### Who can read what

| Value | Supplier | Lender | Verifier | Public |
|---|---|---|---|---|
| Dependency identifiers | own | no | yes, once the supplier opens them, and for good | no |
| Requested advance | no one after submission | | | |
| Advance offered, set aside, collected, still owed | own | no | no | no |
| Drill: own outcome | own, "no" if fewer than 3 suppliers fall | no | no | no |
| Drill: count and money lost | no | yes, zero if fewer than 3 suppliers | no | no |
| Report: total lent, peak loss, peak head count | no | yes, once per member list; peaks only from dependencies with 3 suppliers or more | no | no |
| The lender's free money in the pool | no | not directly, but it can measure it | no | no |
| Evidence hash | yes | yes | yes | yes. Its salt is for that supplier and the verifier only |
| Member addresses, order, timing, cap, number of drills, who collected and who paid back | yes | yes | yes | yes |

All of this rests on Zama's network: a threshold of its key holders could decrypt everything.

### What protects a single supplier

- **Money moves in totals.** The lender can pay in and withdraw as often as it likes, and so measure its free money to the last unit. Free money therefore changes only with a settlement or a batch of repayments. One test makes 492 lender transactions around five collections and learns the total, nothing else.
- **No guessing.** Names are easy to guess, so no function accepts a guessed identifier. Drills only target slots a member submitted, the slot number is encrypted, and the evidence hash is salted.
- **No plants.** A lender could plant suppliers that list a guess, then drill them. But the lender cannot admit members, every member must agree to every change of the list, and nobody is assessed before the verifier has explained all four numbers of everybody: a name in the documents, or a filler. `checkSlots` in `lib/ids.js` does that. The salt comes from the verifier, because a supplier that chose its own could try salts until a filler matched a guess.
- **Nothing about one or two.** Nothing is computed below 5 members. Drill figures, peaks and a supplier's own outcome read zero when fewer than 3 suppliers share the dependency.
- **Few drills.** Three at most for the life of the pool, and none after repayments have been released: a figure from before and one from after would show how much of the batch came from one group.

### How much three drills give away

A drill that returns a figure shows that the owner of that slot is in the group. Take five suppliers, one dependency behind three of them, and a lender that plays perfectly and knows the group has three members:

| Drills | Sure of the exact group | Best guess is right | At least one drill returns a figure |
|---|---|---|---|
| none | 0% | 10% | 0% |
| **3, the most a pool can have** | **0.2%** | **19.5%** | **45%** |
| 12, as in the first version | 71.9% | 90.6% | 100% |

With eight suppliers, three drills leave the best guess right in 3.5% of pools, against 1.8% for no drill at all. `npm run odds` works this out exactly and checks it by playing thousands of pools with the real slot shuffle. It assumes the lender knows nothing else. One that already knows the advances from elsewhere can often read the group off a single loss figure.

### What still leaks

Tests named `OPEN` show the first five.

- **A supplier that joins alone.** Two settlements or two reports around it differ by its advance, and two drills on one slot show whether it is in that group. Newcomers admitted together show only as a sum.
- **A repayment that nobody joins** shows after 30 days. Money a supplier does not collect can go back to the lender after 90 days, and shows 30 days later.
- **Suppliers who help the lender.** A total protects only as many suppliers as keep their own number to themselves. Two helpers in a batch of three leave the third repayment bare; so do four of five in the first settlement.
- **A drill that returns a figure** shows that the slot's owner is in the group. A helper in the same group can add the name.
- **All but one.** If all but one share a dependency, the total less the loss is that one's advance. Figures about groups that overlap can be subtracted in the same way.
- **Refusals.** A refused supplier learns that at least two earlier members share a dependency with it. With only two earlier members, it knows which two. Refused suppliers count in a drill with no money, so a loss may rest on fewer suppliers than the count says.
- **Silence.** On chain, a refused supplier looks like the others only if it collects its zero and pays back its zero.
- **Instalments.** Equal parts spread over several batches can be solved for. Pay back at once, or in uneven parts.
- **Counts of dependencies.** Hidden from all but the verifier: everyone submits four, with fillers. A supplier with more than four must choose, and that is a real limit.
- **Matching across pools.** Identifiers are bound to the pool address, so two pools cannot be compared.

### What a supplier should check before it joins

- The code at the pool's address, that `token` is the official cUSDC, who the verifier is, the cap and the drill budget. None of them can change later.
- The member list. `rosterHashOf` in `lib/ids.js` works out its hash from the addresses of the suppliers it was shown. Agree to that hash, not to whatever the chain says.
- An approved advance is an offer. Until a settlement has set the money aside, the lender can withdraw it. Anyone may call `settle()`, and a supplier can read whether it worked.

### Still open

- **Everything rests on the verifier doing its check.** The contract never sees the names, so it cannot tell whether `checkSlots` was run. If a verifier attests numbers it cannot explain, two planted suppliers can test a guess about another supplier, with a drill or from the second one's refusal alone; an `OPEN` test shows it. Nothing on chain can tell a real company from a fake one. Suppliers must trust the verifier.
- **Until 31 December 2026 an honest verifier could miss this.** Fillers were plain random numbers, and the check only asked whether every name in the documents was there. A guess could pass as a filler. Pools whose lists were sealed the old way have that weakness; the contract itself did not change.
- **The verifier sees every member's names**, because nobody is assessed before it has looked. It keeps that access for good, also for a member that is removed. It never sees an amount.
- **Omission.** Encryption cannot show that a supplier left something out. What helps: every assessed supplier has given the verifier permanent read access to exactly what it submitted, so an omission can be proven after a real outage. What would help more: buyers countersigning purchase records, and a bond lost when an omission is proven. Neither is built.
- **The link to the real world.** The verifier's hash fixes which names it checked, not that they are true.
- **A holdout** cannot freeze a pool, since the lender or the verifier can remove anyone who has not been assessed. It can block any newcomer.
- **One advance each, eight suppliers in all.** An assessed supplier keeps its seat, even after it has paid everything back.
- **Repayment** is voluntary. The lender sees only totals, so real collections would need a disclosure rule.
- **Suppliers can end the drills.** Once money has been set aside, three of them can do it by paying back, even nothing. A lender should drill before it funds the pool.
- **Stray tokens.** Tokens sent to the contract by a plain transfer are not counted and cannot be taken out again.
- Not audited by anyone outside this project.

## Identifiers

Two suppliers match only if they reach the same text, so free text is refused. Accepted forms: `lei:` and `gln:` (check digits verified), `port:` (UN/LOCODE; the country code is checked, the place is not) and `cloud:provider/region`, checked against a list of six providers and their regions. A typing mistake such as `cloud:aws/us-east1` would silently miss a shared dependency, so it is refused with a suggestion. A region newer than the list must first be added to `lib/regions.js`.

Case, spacing and Unicode forms are normalised, a short alias list maps known spellings, and the result is hashed with the pool address to 64 bits. Two suppliers naming the same thing at different levels ("the company" and "the plant") will not match.

## Why a chain at all?

The honest answer: **for the analysis alone, you do not need one.** Five companies and an off-chain MPC or private set intersection service could compute the same thing more cheaply, and large firms are unlikely to put even encrypted supply-chain data on a public chain. The membership list and the timing are public here, which alone may rule them out.

The chain earns its place when the answer **controls money**. The lender cannot override the covenant, suppliers can see the query budget and access rules before they submit, no party runs the server, and a refusal needs no explanation from anyone. That fits onchain credit pools and smaller suppliers better than a bank's third-party risk team. It would be stronger with real pool depositors who rely on the covenant, or with several lenders sharing one check.

## Scale

Cost per supplier grows with the number of earlier members. A pool of 8 with 4 slots peaks at 13.6M of 20M HCU in one transaction. Checking one slot per step instead of two would allow larger pools. If the possible dependencies come from a public list of at most 256, a bitmap is about 15 times cheaper per pair at 4 slots and 59 times at 8. It is not used because it limits what suppliers can declare and does not directly give the money behind each dependency. Measurements are in VERIFICATION.md.

## Licence

MIT, see [LICENSE](LICENSE). The two typefaces, Instrument Sans and Spline Sans Mono, are under the SIL Open Font License.
