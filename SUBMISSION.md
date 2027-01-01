# Submission

**Name:** Faultline
**Track:** Zama, Confidential Onchain Finance (BNB Privacy Hackathon)
**One line:** A supplier-advance pool that refuses to put too much money behind one hidden dependency, without anyone revealing their supply chain.

**Description:**
Lenders spread advances across suppliers to spread risk. Often three of those suppliers rely on the same factory, and nobody knows, because no supplier will publish who it depends on.

In Faultline, suppliers submit their dependencies encrypted, and an independent verifier checks them against documents. The contract compares them with Zama FHE and holds one rule: no single dependency may carry more than a set amount of the pool's money. A supplier that would break the rule is offered zero, and only that supplier can see it. The lender can fail a sealed dependency and learn how many suppliers fall and how much money is behind them, if at least three do, but never which dependency it was. All advances are set aside in one step and then collected in confidential cUSDC, so even the lender's own balance shows it only the total.

Confidentiality is essential here: without it no supplier takes part. We assume some lenders will cheat. The lender cannot admit suppliers, every member must agree to every change, groups of one or two read as zero, a pool gets three drills in its life, and repayments reach the lender in batches. We also state what is not solved: a supplier can leave something out, a verifier who colludes with the lender can test guesses, and a supplier that joins or repays alone can be singled out.

| What the track asks for | Where |
|---|---|
| Live web demo | https://faultline-pool.netlify.app |
| BSC testnet deployment | Latest full run, on the page, 31 December 2026: [`0x6a46a3ba37414e4a567d3654cc583d2b23c7361b`](https://testnet.bscscan.com/address/0x6a46a3ba37414e4a567d3654cc583d2b23c7361b). Recorded run from the script, 26 December 2026: [`0xf736e10ef2c0aaca11f76a6df9c9d5389f43a632`](https://testnet.bscscan.com/address/0xf736e10ef2c0aaca11f76a6df9c9d5389f43a632), every transaction in `docs/testnet-run.json` |
| Contract and frontend code | `contracts/Faultline.sol`, `web/`, `landing/` |
| What stays encrypted, and who can read it | [README, "Who can read what"](README.md#who-can-read-what) |
| What was tested, and what was not | [VERIFICATION.md](VERIFICATION.md) |

## Run it on BSC testnet yourself

1. `npm run preflight:bsc`. **Stop if any check fails.**
2. Make a new testnet-only wallet and get tBNB for it. Then `npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY`.
3. Copy `web/deployment.bsc.example.json` to `web/public/deployment.json` and put in a **new throwaway phrase**. It will be public. Do not reuse the deployer wallet. Send some tBNB to its account 0, which is the lender and does most of the work.
4. `DEMO_MNEMONIC="the phrase" npm run probe`. It asks Zama's network for three computed values. If they do not come back, look at status.zama.org and wait: nothing below works before that.
5. `VERIFIER=0x... npm run deploy:bsc` puts up a single pool. Use a different address from the deployer. The script prints the source-verification command, which needs an Etherscan API key. The page and `npm run live` open pools of their own, so they do not need this step.
6. `node scripts/fund-demo.mjs web/public/deployment.json 0.002` gives the other accounts gas.
7. `npm run live` runs the whole story without the page and prints each step; `scripts/live.ts` says what it needs. With `LOCAL=http://127.0.0.1:4245` it rehearses on a local chain. One story costs about 0.004 tBNB, of which the lender pays 0.003.
8. `npm run demo` serves the page locally, now on BSC testnet.
9. `DEMO_MNEMONIC="the phrase" npm run site` puts the landing page and the demo in `site/`. Host that folder on a static host. **The phrase is public from then on.**

**Nothing in the public demo is secret.** Anyone can read as any supplier, as the verifier or as the lender, and can go on doing so later: what was typed stays on the chain. Do not enter the names of real suppliers. Anyone can also use up its test gas. A visitor's three drills are their own, since every visit opens a new pool. The secrecy is real only when every party holds its own key.
