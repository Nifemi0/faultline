# Handoff notes, 26 December 2026

What the first build session knew that is not in the other documents. No keys are here or in the repo.

## On BSC testnet

| What | Address |
|---|---|
| Finished demo pool | `0xcf280142262b22dcbdcf77661665e501383def8e` |
| First deployment, unused | `0x3609a7959e4d4caf45dde598fbad4580076b637a` |
| Latest probe | `0x725ed0b97c21758992c9fa5c242db53dd4f396df` |
| Old deployer wallet, almost empty | `0xAF0f9DAE8D70Ecde57f85e543178D787d5Db07D9` |

The old wallets' keys were made in that session's container and were not passed on. **Start a new pool with new wallets.** On 26 December the user had 0.0122 tBNB moved to `0x92F3384095859F90ae2DAe93bFD3123FD9c20b54`.

## Things that cost time

- The network's lowest accepted tip is 0.1 gwei. viem's own guess was lower and was refused, so `hardhat.config.ts` and `web/chain.ts` set it.
- The public RPC answers from several machines, and some lag. `web/chain.ts` reads at the block of its own last transaction. Without that, a run failed with `NothingToAssess`.
- For chain 97 the toolkit checks Zama's public key against a contract on Sepolia. `web/chain.ts` passes a Sepolia client for this. Do not switch the check off.
- Decryption that stays "queued" may be an outage. Run `npm run probe` first, then read https://status.zama.org. An outage lasted from 24 December, 19:20 UTC at the latest, until some time before 25 December, 07:10 UTC.
- Do not run two `hardhat run` commands at the same moment. They clash over the compile cache.
- The test with 60 random pools takes almost two minutes. `CASES=4` gives a quick run.

## Still open

- The browser page has not run against BSC testnet. Only `scripts/live.ts` has.
- Source verification on the explorer.
- Hosting the page. `faultline.nuvixes.studio` was suggested, and the user has not approved it.
- Video, X post, HackQuest registration, and making the repo public: the user's decisions.
