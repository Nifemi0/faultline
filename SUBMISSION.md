# Submission

Nothing here has been submitted, deployed or posted.

## Draft text

**Name:** Faultline
**Track:** Zama, Confidential Onchain Finance
**One line:** A supplier-advance pool that refuses to put too much money behind one hidden dependency, without anyone revealing their supply chain.

**Description:**
Lenders spread advances across suppliers to spread risk. Often three of those suppliers rely on the same factory, and nobody knows, because no supplier will publish who it depends on.

In Faultline, suppliers submit their dependencies encrypted. The contract compares them with Zama FHE and holds one rule: no single dependency may carry more than a set amount of the pool's money. A supplier that would break the rule is offered zero, and only that supplier can see it. The lender can fail a sealed dependency and learn how many suppliers fall and how much money is behind them, but never which dependency it was. Advances are paid in confidential cUSDC.

Confidentiality is essential here: without it no supplier takes part. We assume some lenders will cheat. The lender cannot admit suppliers, every member must agree to every change, small counts are hidden, and the number of drills is fixed for good. We also state what is not solved: a supplier can leave something out, and a verifier who colludes with the lender can test guesses.

*Change "is paid in confidential cUSDC" only if the testnet version differs. Do not submit until it runs on chain 97.*

## Demo script (about 2 minutes; the track asks for a three-minute video)

| Time | Show | Say |
|---|---|---|
| 0:00 | Start screen | "Five suppliers. Five backup plans. Which of them fail together?" |
| 0:12 | Desks, two spellings of one factory | "Each names what it depends on, in its own words. Only it sees this." |
| 0:25 | Press **Seal and check** | "Now it's encrypted. The contract compares them without opening them. One supplier is refused: it would put more than $200,000 behind one dependency." |
| 0:50 | A slot's handle, then the same transaction on BscScan | "This is all the public sees." |
| 1:00 | Press **Fail this dependency** | "I'll fail this one. I don't know what it is. Three of five go down." |
| 1:20 | Add the sixth, then fail again | "Everyone must agree before a newcomer joins. Same failure: exposure drops from 50% to 40%." |
| 1:40 | **Try to read it** as Lender | "I'm the lender. Refused, refused, refused." |
| 1:50 | Payout | "Paid in confidential dollars. What we can't stop is a supplier who leaves something out. The verifier can prove it afterwards." |

## Deploy steps (for you to run after approving)

1. Allow the hosts below, then `npm run preflight:bsc`. **Stop if any HCU limit fails.**
2. Make a new testnet-only wallet. Get tBNB from the official faucet. Entrants report 0.3 tBNB a day and a condition: the wallet must hold at least 0.002 BNB on mainnet, which **may mean spending real money**.
3. `npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY`
4. `VERIFIER=0x... npm run deploy:bsc`. Use a different address from the deployer. The script prints the source-verification command, which needs an Etherscan API key.
5. Copy `web/deployment.bsc.example.json` to `web/public/deployment.json` and put in a **new throwaway phrase**. It will be public. Do not reuse the deployer wallet.
6. Fund account 0 of that phrase, then `node scripts/fund-demo.mjs web/public/deployment.json 0.02` for the others. The amount is a guess: check it against real gas.
7. `npm run demo` still serves the page locally, but it now uses BSC testnet. Run the full flow. **This path has never run. Allow a day for fixes.** Likely trouble: decryption delay after each transaction, encryption time in the browser, and the per-block HCU limit.
8. `npm run build` and host `dist/` on a static host.

**A choice about the live demo:** with a public phrase, anyone can run the full demo, and anyone can drain the test gas. The alternative is a small server that holds the keys and limits use. I suggest the public phrase with little gas in it, plus a recorded run and transaction links as a fallback.

## Plan

| Date | Do |
|---|---|
| 24-27 Dec | Confirm eligibility (the page does not say). Decide on the items below |
| 28-29 Dec | Preflight, wallet, first deployment |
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
3. **Testnet wallet and deployment** on BSC testnet, and whether to hold 0.002 BNB on mainnet if the faucet needs it.
4. **Public demo keys**, or a small server.
5. **Public GitHub repo, hosting account, X thread or article, HackQuest registration.** None created.

## Hosts still needed

| Host | Why |
|---|---|
| `www.zama.org`, `docs.zama.org` | Track post, current limits |
| `ethereum-sepolia-rpc.publicnode.com` | Possibly: `@zama-fhe/sdk` checks encryption keys against Sepolia |
| `relayer.testnet.zama.org` | Encryption proofs and decryption. It may redirect key downloads to another host |
| `api.etherscan.io`, `testnet.bscscan.com` | Source verification, explorer links |
