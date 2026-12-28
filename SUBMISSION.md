# Submission

Nothing here has been submitted or posted. The present contract ran the whole story on BSC testnet on 26 December 2026, from the script and from the page: `0xf736e10ef2c0aaca11f76a6df9c9d5389f43a632`. Older pools have known leaks, so do not show them.

## Draft text

**Name:** Faultline
**Track:** Zama, Confidential Onchain Finance
**One line:** A supplier-advance pool that refuses to put too much money behind one hidden dependency, without anyone revealing their supply chain.

**Description:**
Lenders spread advances across suppliers to spread risk. Often three of those suppliers rely on the same factory, and nobody knows, because no supplier will publish who it depends on.

In Faultline, suppliers submit their dependencies encrypted, and an independent verifier checks them against documents. The contract compares them with Zama FHE and holds one rule: no single dependency may carry more than a set amount of the pool's money. A supplier that would break the rule is offered zero, and only that supplier can see it. The lender can fail a sealed dependency and learn how many suppliers fall and how much money is behind them, if at least three do, but never which dependency it was. All advances are set aside in one step and then collected in confidential cUSDC, so even the lender's own balance shows it only the total.

Confidentiality is essential here: without it no supplier takes part. We assume some lenders will cheat. The lender cannot admit suppliers, every member must agree to every change, groups of one or two read as zero, a pool gets three drills in its life, and repayments reach the lender in batches. We also state what is not solved: a supplier can leave something out, a verifier who colludes with the lender can test guesses, and a supplier that joins or repays alone can be singled out.

*Change "is paid in confidential cUSDC" only if the testnet version differs. Do not submit until it runs on chain 97.*

## Demo script (about 2 minutes; the track asks for a three-minute video)

| Time | Show | Say |
|---|---|---|
| 0:00 | Start screen | "Five suppliers. Five backup plans. Which of them fail together?" |
| 0:12 | Desks, two spellings of one factory | "Each names what it depends on, in its own words. Its competitors and the lender never see this." |
| 0:25 | Press **Seal and check five suppliers** | "Now it's encrypted. An independent verifier checks everybody's papers first. Then the contract compares them without opening them. One supplier is refused: it would put more than $200,000 behind one dependency." |
| 0:55 | A slot's handle, then the same transaction on BscScan | "This is all the public sees." |
| 1:05 | Press **Fail this dependency** | "I'm the lender. I get three of these tests for the life of the pool. I'll fail this one. I don't know what it is. Three of five go down." |
| 1:25 | Add the sixth, then fail again | "Everyone must agree before a newcomer joins. Same failure: exposure drops from 50% to 40%." |
| 1:45 | Ask for a supplier's secrets as the lender | "Refused, refused, refused." |
| 1:55 | Press **Pay the advances** | "Every advance is set aside in one step, so even my own balance only shows me the total. What we can't stop is a supplier who leaves something out. The verifier can prove it afterwards." |

Check the button names against the page before recording.

## Deploy steps (for you to run after approving)

1. Allow the hosts below, then `npm run preflight:bsc`. **Stop if any check fails.** It passed on 25 December.
2. Make a new testnet-only wallet. Get tBNB from the official faucet. Entrants report 0.3 tBNB a day and a condition: the wallet must hold at least 0.002 BNB on mainnet, which **may mean spending real money**.
3. `npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY`
4. Copy `web/deployment.bsc.example.json` to `web/public/deployment.json` and put in a **new throwaway phrase**. It will be public. Do not reuse the deployer wallet. Send some tBNB to its account 0, which is the lender and does most of the work.
5. `DEMO_MNEMONIC="the phrase" npm run probe`. It asks Zama's network for three computed values. On 24 December none came back, because of a fault on Zama's side (status.zama.org). **Wait until they do; nothing below works before that.**
6. `VERIFIER=0x... npm run deploy:bsc`. Use a different address from the deployer. This is the present contract, with three drills. The script prints the source-verification command, which needs an Etherscan API key. Put the new address in README.md and VERIFICATION.md in place of the old one.
7. `node scripts/fund-demo.mjs web/public/deployment.json 0.002` gives the other accounts gas. On the local chain one full story takes 66.5M gas from the lender, 2.4M from each supplier and 0.9M from the verifier. At the network's minimum price that is about 0.007, 0.0003 and 0.0001 tBNB. Check this against real gas after the first run.
8. `npm run live` runs the whole story without the page and prints each step; `scripts/live.ts` says what it needs. With `LOCAL=http://127.0.0.1:4245` it rehearses on a local chain; that has been done. It ran on BSC testnet on 26 December, and so did the page. One story costs about 0.004 tBNB, of which the lender pays 0.003. **The page takes about 9 minutes for the whole story, so cut the waiting out of the video.**
9. `npm run demo` still serves the page locally, but it now uses BSC testnet. Run the full flow there too.
10. `DEMO_MNEMONIC="the phrase" npm run site` puts the landing page and the demo in `site/`. Host that folder on a static host. **The phrase is public from then on.** Done on 28 December: https://faultline-pool.netlify.app

**Nothing in the public demo is secret.** The phrase is public, so anyone can read as any supplier, as the verifier or as the lender, and can go on doing so later: what was typed stays on the chain. **Visitors must not enter the names of real suppliers.** The page has to say this next to the input fields, and so should the X post. The secrecy is real only when every party holds its own key.

**A choice about the live demo:** with a public phrase, anyone can run the full demo, and anyone can drain the test gas. A visitor's three drills are their own, since every visit opens a new pool. The alternative is a small server that holds the keys and limits use. I suggest the public phrase with little gas in it, plus a recorded run and transaction links as a fallback.

## Plan

| Date | Do |
|---|---|
| 24-27 Dec | Confirm eligibility (the page does not say). Decide on the items below |
| 28-29 Dec | Preflight, wallet, probe, deployment of the present contract |
| 30 Dec-3 Jan | Get the full flow working with real encryption. **If it does not work by 3 Jan, drop this entry** and put the time into the others |
| 4-6 Jan | Host the page. Save transaction links |
| 7-9 Jan | Ask someone in trade credit or supplier finance if they would use it. Quote them only with permission |
| 10-11 Jan | Buffer. DOMINO closes on the 11th |
| 12 Jan | Record the video |
| 13 Jan | Publish the repo and X post, and submit |
| 14-15 Jan | Fixes only. Closes 23:59 UTC on 15 Jan |

## Decisions needed from you

1. **Finance framing.** I turned the analyser into a funding pool, because the track asks for a finance app. Agree?
2. **Network access** for the hosts below.
3. **Testnet wallet and a second deployment** on BSC testnet, and whether to hold 0.002 BNB on mainnet if the faucet needs it.
4. ~~Public demo keys~~: approved and published on 28 December. The demo wallet only needs test BNB from time to time.
5. **Public GitHub repo, X thread or article, HackQuest registration.** None created yet. The demo is hosted on Netlify.

## Hosts still needed

| Host | Why |
|---|---|
| `www.zama.org`, `docs.zama.org` | Track post, current limits |
| `ethereum-sepolia-rpc.publicnode.com` | Possibly: `@zama-fhe/sdk` checks encryption keys against Sepolia |
| `relayer.testnet.zama.org`, `zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com` | Encryption proofs, decryption, and the public key. Both answered on 25 December |
| `api.etherscan.io`, `testnet.bscscan.com` | Source verification, explorer links |
